-- NEXAU · PilotLog db8 / v16.2 cloud contract
-- Opaque Core JSON only. Server never mints activity IDs, never recalculates, never
-- inspects manualFields. One table, two write RPCs + health/gc/wipe.
-- Slots: building + current + previous.
-- Review 2026-12-10: prune/GC split, incorporated deltas, chunk UPDATE+lease,
-- snapshot structure, activate return contract, delta idempotency, REST locked
-- to snapshot-chunk building, compact refuses unincorporated deltas, pgcrypto
-- on RPC search_path.
-- SY-03 (2026-12-17): persistent delete-identity gate on delta writes after
-- compaction; 24h GC remains incomplete snapshot-building cleanup only — never
-- auto-collects tombstones by time. SQL cloud apply is a separate authorization.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.pilotlog_entries (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  data jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS pilotlog_entries_user_id_idx
  ON public.pilotlog_entries (user_id);

CREATE INDEX IF NOT EXISTS pilotlog_entries_user_kind_generation_idx
  ON public.pilotlog_entries (user_id, (data->>'kind'), (data->>'generation'));

CREATE UNIQUE INDEX IF NOT EXISTS pilotlog_entries_delta_head_idx
  ON public.pilotlog_entries (user_id, (data->>'key'))
  WHERE data->>'kind' = 'delta162';

CREATE UNIQUE INDEX IF NOT EXISTS pilotlog_entries_delta_log_idx
  ON public.pilotlog_entries (user_id, (data->>'generation'), ((data->>'seq')::bigint))
  WHERE data->>'kind' = 'delta162-log';

CREATE UNIQUE INDEX IF NOT EXISTS pilotlog_entries_active_meta_user_idx
  ON public.pilotlog_entries (user_id)
  WHERE data->>'kind' = 'active-meta';

CREATE UNIQUE INDEX IF NOT EXISTS pilotlog_entries_snapshot_chunk_idx
  ON public.pilotlog_entries (user_id, (data->>'generation'), (data->>'section'), ((data->>'index')::int))
  WHERE data->>'kind' = 'snapshot-chunk';

CREATE UNIQUE INDEX IF NOT EXISTS pilotlog_entries_building_lease_user_idx
  ON public.pilotlog_entries (user_id)
  WHERE data->>'kind' = 'building-lease';

ALTER TABLE public.pilotlog_entries SET (
  autovacuum_enabled = true,
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02
);

ALTER TABLE public.pilotlog_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pilotlog_entries FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pilotlog_entries_select ON public.pilotlog_entries;
DROP POLICY IF EXISTS pilotlog_entries_insert ON public.pilotlog_entries;
DROP POLICY IF EXISTS pilotlog_entries_update ON public.pilotlog_entries;
DROP POLICY IF EXISTS pilotlog_entries_delete ON public.pilotlog_entries;

CREATE POLICY pilotlog_entries_select ON public.pilotlog_entries
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- REST may only write building snapshot chunks. Pointer, deltas and leases go through RPCs.
CREATE POLICY pilotlog_entries_insert ON public.pilotlog_entries
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND data->>'protocol' = 'db8'
    AND data->>'kind' = 'snapshot-chunk'
  );

CREATE POLICY pilotlog_entries_update ON public.pilotlog_entries
  FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    AND data->>'protocol' = 'db8'
    AND data->>'kind' = 'snapshot-chunk'
  )
  WITH CHECK (
    user_id = auth.uid()
    AND data->>'protocol' = 'db8'
    AND data->>'kind' = 'snapshot-chunk'
  );

REVOKE ALL ON public.pilotlog_entries FROM PUBLIC;
REVOKE ALL ON public.pilotlog_entries FROM anon;
REVOKE ALL ON public.pilotlog_entries FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.pilotlog_entries TO authenticated;

CREATE OR REPLACE FUNCTION public.pilotlog_uid()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_validate_meta(meta jsonb)
RETURNS void
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  sections text[] := ARRAY['databaseRecords','databaseValues','databaseMeta'];
  section text;
  chunk_sum int := 0;
BEGIN
  IF meta IS NULL OR jsonb_typeof(meta) <> 'object' THEN
    RAISE EXCEPTION 'Invalid central database revision or format';
  END IF;
  IF COALESCE(meta->>'version','') !~ '^\d+(\.\d+)*$' THEN
    RAISE EXCEPTION 'Incompatible central database revision or format';
  END IF;
  IF split_part(meta->>'version', '.', 1)::int > 16 THEN
    RAISE EXCEPTION 'Incompatible central database revision or format';
  END IF;
  IF COALESCE((meta->>'syncVersion')::int, 16) <> 16 THEN
    RAISE EXCEPTION 'Incompatible central database revision or format';
  END IF;
  IF COALESCE(meta->>'digestFormat','canonical-json-v1') <> 'canonical-json-v1' THEN
    RAISE EXCEPTION 'Incompatible central database revision or format';
  END IF;
  IF COALESCE(meta->>'generation','') = '' THEN
    RAISE EXCEPTION 'Invalid central database section manifest';
  END IF;
  IF meta->>'revision' IS NULL OR (meta->>'revision')::bigint < 1 THEN
    RAISE EXCEPTION 'Incompatible central database revision or format';
  END IF;
  IF (
    SELECT coalesce(array_agg(jsonb_object_keys ORDER BY jsonb_object_keys), ARRAY[]::text[])
    FROM jsonb_object_keys(coalesce(meta->'counts','{}'::jsonb))
  ) IS DISTINCT FROM ARRAY['databaseMeta','databaseRecords','databaseValues'] THEN
    RAISE EXCEPTION 'Invalid central database section manifest';
  END IF;
  FOREACH section IN ARRAY sections LOOP
    IF COALESCE((meta->'counts'->>section)::int, -1) < 0
       OR COALESCE(meta->'digests'->>section, '') !~ '^[0-9a-f]{32}$'
       OR COALESCE((meta->'chunkCounts'->>section)::int, 0) < 1 THEN
      RAISE EXCEPTION 'Invalid manifest: %', section;
    END IF;
    chunk_sum := chunk_sum + (meta->'chunkCounts'->>section)::int;
  END LOOP;
  IF (meta->'counts'->>'databaseMeta')::int <> 1 OR chunk_sum <> (meta->>'rowCount')::int THEN
    RAISE EXCEPTION 'Invalid manifest: rowCount';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_snapshot_section_items(uid uuid, gen text, section text)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, extensions, pg_temp
AS $$
  SELECT COALESCE((
    SELECT jsonb_agg(t.elem ORDER BY (e.data->>'index')::int, t.ord)
    FROM public.pilotlog_entries e
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e.data->'items', '[]'::jsonb))
      WITH ORDINALITY AS t(elem, ord)
    WHERE e.user_id = uid
      AND e.data->>'kind' = 'snapshot-chunk'
      AND e.data->>'generation' = gen
      AND e.data->>'section' = section
  ), '[]'::jsonb);
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_verify_snapshot(uid uuid, meta jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  gen text := meta->>'generation';
  sections text[] := ARRAY['databaseRecords','databaseValues','databaseMeta'];
  section text;
  expected_chunks int;
  expected_count int;
  got_chunks int;
  got_items int;
  chunk jsonb;
  i int;
BEGIN
  PERFORM public.pilotlog_validate_meta(meta);

  IF EXISTS (
    SELECT 1 FROM public.pilotlog_entries
    WHERE user_id = uid
      AND data->>'kind' = 'snapshot-chunk'
      AND data->>'generation' = gen
      AND data->>'section' NOT IN ('databaseRecords','databaseValues','databaseMeta')
  ) THEN
    RAISE EXCEPTION 'Invalid central database section manifest';
  END IF;

  FOREACH section IN ARRAY sections LOOP
    expected_chunks := (meta->'chunkCounts'->>section)::int;
    expected_count := (meta->'counts'->>section)::int;

    SELECT COUNT(*), COALESCE(SUM(jsonb_array_length(COALESCE(data->'items','[]'::jsonb))), 0)
      INTO got_chunks, got_items
    FROM public.pilotlog_entries
    WHERE user_id = uid
      AND data->>'kind' = 'snapshot-chunk'
      AND data->>'generation' = gen
      AND data->>'section' = section;

    IF got_chunks <> expected_chunks THEN
      RAISE EXCEPTION 'Central database is incomplete: % chunks, expected %', got_chunks, expected_chunks;
    END IF;
    IF got_items <> expected_count THEN
      RAISE EXCEPTION 'Central database count mismatch in %', section;
    END IF;

    FOR i IN 0 .. expected_chunks - 1 LOOP
      SELECT data INTO chunk
      FROM public.pilotlog_entries
      WHERE user_id = uid
        AND data->>'kind' = 'snapshot-chunk'
        AND data->>'generation' = gen
        AND data->>'section' = section
        AND (data->>'index')::int = i;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Central database is incomplete: % chunk % missing', section, i;
      END IF;
      IF chunk->>'protocol' IS DISTINCT FROM 'db8'
         OR chunk->>'kind' IS DISTINCT FROM 'snapshot-chunk'
         OR chunk->>'generation' IS DISTINCT FROM gen
         OR chunk->>'section' IS DISTINCT FROM section
         OR COALESCE((chunk->>'totalChunks')::int, -1) <> expected_chunks
         OR jsonb_typeof(chunk->'items') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Central database chunk structure mismatch in %', section;
      END IF;
      IF chunk->'checks' IS NOT NULL
         AND jsonb_typeof(chunk->'checks') = 'array'
         AND jsonb_array_length(chunk->'checks') <> jsonb_array_length(chunk->'items') THEN
        RAISE EXCEPTION 'Integrity: % chunk % /items', section, i;
      END IF;
    END LOOP;

    IF EXISTS (
      SELECT 1 FROM public.pilotlog_entries
      WHERE user_id = uid
        AND data->>'kind' = 'snapshot-chunk'
        AND data->>'generation' = gen
        AND data->>'section' = section
        AND ((data->>'index')::int < 0 OR (data->>'index')::int >= expected_chunks)
    ) THEN
      RAISE EXCEPTION 'Central database chunk structure mismatch in %', section;
    END IF;

    IF COALESCE(meta->'digests'->>section, '') !~ '^[0-9a-f]{32}$' THEN
      RAISE EXCEPTION 'Central database integrity check failed in %', section;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_delta_incorporated(uid uuid, snapshot_gen text, head jsonb)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  key_json jsonb;
  kind text;
  rec_id text;
  val jsonb;
  records jsonb;
  values_doc jsonb;
  collection jsonb;
BEGIN
  BEGIN
    key_json := (head->>'key')::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN false;
  END;
  IF jsonb_typeof(key_json) <> 'array' OR jsonb_array_length(key_json) <> 2 THEN
    RETURN false;
  END IF;
  kind := key_json->>0;
  rec_id := key_json->>1;
  val := head->'value';
  IF val IS NULL OR jsonb_typeof(val) = 'null' THEN
    val := NULL;
  END IF;

  IF kind = 'activity' THEN
    records := public.pilotlog_snapshot_section_items(uid, snapshot_gen, 'databaseRecords');
    IF val IS NULL THEN
      RETURN NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(records) r WHERE r->>'id' = rec_id
      );
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM jsonb_array_elements(records) r
      WHERE r->>'id' = rec_id AND r = val
    );
  END IF;

  values_doc := public.pilotlog_snapshot_section_items(uid, snapshot_gen, 'databaseValues');
  SELECT e->'value' INTO collection
  FROM jsonb_array_elements(values_doc) e
  WHERE e->>'key' = kind;

  IF collection IS NULL THEN
    RETURN val IS NULL;
  END IF;

  IF jsonb_typeof(collection) = 'array' THEN
    IF val IS NULL THEN
      RETURN NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(collection) r
        WHERE r->>'id' = rec_id OR r->>'eventId' = rec_id
      );
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM jsonb_array_elements(collection) r
      WHERE (r->>'id' = rec_id OR r->>'eventId' = rec_id)
        AND (r = val OR (r - 'photoData') = (val - 'photoData'))
    );
  END IF;

  IF jsonb_typeof(collection) = 'object' THEN
    IF rec_id = 'settings' THEN
      IF val IS NULL THEN
        RETURN false;
      END IF;
      RETURN collection = val
          OR (collection - 'profilePhotoData') = (val - 'profilePhotoData');
    END IF;
    IF val IS NULL THEN
      RETURN NOT (collection ? rec_id);
    END IF;
    RETURN collection -> rec_id IS NOT DISTINCT FROM val;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_assert_deltas_incorporated(uid uuid, delta_gen text, snapshot_gen text)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  head jsonb;
BEGIN
  IF COALESCE(delta_gen, '') = '' OR COALESCE(snapshot_gen, '') = '' THEN
    RETURN;
  END IF;
  FOR head IN
    SELECT data
    FROM public.pilotlog_entries
    WHERE user_id = uid
      AND data->>'kind' = 'delta162'
      AND data->>'generation' = delta_gen
  LOOP
    IF NOT public.pilotlog_delta_incorporated(uid, snapshot_gen, head) THEN
      RAISE EXCEPTION 'Conflict: concurrent delta not in snapshot' USING ERRCODE = '23505';
    END IF;
  END LOOP;
END;
$$;

DROP FUNCTION IF EXISTS public.pilotlog_prune_generations(uuid, text);
DROP FUNCTION IF EXISTS public.pilotlog_prune_generations(uuid, text, text);

CREATE OR REPLACE FUNCTION public.pilotlog_prune_generations(uid uuid, keep_current text, keep_previous text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
  DELETE FROM public.pilotlog_entries
  WHERE user_id = uid
    AND data->>'kind' = 'building-lease';

  DELETE FROM public.pilotlog_entries
  WHERE user_id = uid
    AND data->>'kind' = 'snapshot-chunk'
    AND COALESCE(data->>'generation','') IS DISTINCT FROM keep_current
    AND COALESCE(data->>'generation','') IS DISTINCT FROM COALESCE(keep_previous,'');

  -- Deltas of an older generation are dropped only after activate verified they
  -- are incorporated in keep_current. Previous keeps snapshot only.
  DELETE FROM public.pilotlog_entries
  WHERE user_id = uid
    AND data->>'kind' IN ('delta162', 'delta162-log')
    AND COALESCE(data->>'generation','') IS DISTINCT FROM keep_current;
END;
$$;

-- SY-03: the 24-hour window below is only for incomplete snapshot construction
-- (building-lease / orphan building chunks). It is NOT trash retention and MUST
-- NOT delete sync-ledger tombstones or any persistent delete identity.
CREATE OR REPLACE FUNCTION public.pilotlog_gc_building()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  uid uuid := public.pilotlog_uid();
  keep_current text;
  keep_previous text;
  lease_gen text;
  lease_at timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(uid::text));
  SELECT data->'payload'->>'generation', data->'payload'->>'previousGeneration'
    INTO keep_current, keep_previous
  FROM public.pilotlog_entries
  WHERE user_id = uid AND data->>'kind' = 'active-meta';

  SELECT data->>'generation', updated_at INTO lease_gen, lease_at
  FROM public.pilotlog_entries
  WHERE user_id = uid AND data->>'kind' = 'building-lease';

  IF lease_gen IS NOT NULL
     AND lease_gen IS DISTINCT FROM keep_current
     AND lease_gen IS DISTINCT FROM keep_previous
     AND COALESCE(lease_at, '-infinity'::timestamptz) < now() - interval '24 hours' THEN
    DELETE FROM public.pilotlog_entries
    WHERE user_id = uid
      AND (
        (data->>'kind' = 'snapshot-chunk' AND data->>'generation' = lease_gen)
        OR (data->>'kind' = 'building-lease')
      );
    RETURN;
  END IF;

  DELETE FROM public.pilotlog_entries
  WHERE user_id = uid
    AND data->>'kind' = 'snapshot-chunk'
    AND COALESCE(data->>'generation','') IS DISTINCT FROM COALESCE(keep_current,'')
    AND COALESCE(data->>'generation','') IS DISTINCT FROM COALESCE(keep_previous,'')
    AND (lease_gen IS NULL OR data->>'generation' IS DISTINCT FROM lease_gen)
    AND updated_at < now() - interval '24 hours';
END;
$$;

-- SY-03: read compact/delete ledger rows from the active snapshot values section.
CREATE OR REPLACE FUNCTION public.pilotlog_snapshot_sync_ledger(uid uuid, snapshot_gen text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  values_doc jsonb;
  ledger jsonb := '[]'::jsonb;
BEGIN
  IF COALESCE(snapshot_gen, '') = '' THEN
    RETURN ledger;
  END IF;
  values_doc := public.pilotlog_snapshot_section_items(uid, snapshot_gen, 'databaseValues');
  SELECT e->'value' INTO ledger
  FROM jsonb_array_elements(values_doc) e
  WHERE e->>'key' = 'pilotlog8_sync_ledger_v1';
  IF ledger IS NULL OR jsonb_typeof(ledger) <> 'array' THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN ledger;
END;
$$;

-- SY-03: whether a non-null write would resurrect a persistently deleted identity.
-- Mirrors client effectiveCloudDeletion for activities/trips/expiry (incl. activity
-- aliases flights/roster/duties). delete-collection does not hit later inserts
-- whose _updatedAt is after the collection delete. Null writes (deletes) never block.
-- A zeroed change_base after compaction does not make a deleted identity new.
CREATE OR REPLACE FUNCTION public.pilotlog_persistent_delete_blocks(
  uid uuid,
  snapshot_gen text,
  change_key text,
  change_value jsonb
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  key_json jsonb;
  kind text;
  rec_id text;
  ledger jsonb;
  entry jsonb;
  deleted jsonb := NULL;
  specific boolean := false;
  collections text[];
  coll text;
  entry_at text;
  item_at text;
BEGIN
  IF change_value IS NULL OR jsonb_typeof(change_value) = 'null' THEN
    RETURN false;
  END IF;
  BEGIN
    key_json := change_key::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN false;
  END;
  IF jsonb_typeof(key_json) <> 'array' OR jsonb_array_length(key_json) <> 2 THEN
    RETURN false;
  END IF;
  kind := key_json->>0;
  rec_id := key_json->>1;
  IF kind = 'pilotlog8_sync_ledger_v1' THEN
    RETURN false;
  END IF;
  IF kind = 'activity' THEN
    collections := ARRAY['activities', 'flights', 'roster', 'duties'];
  ELSIF kind = 'pilotlog7_trips_v1' THEN
    collections := ARRAY['trips'];
  ELSIF kind = 'pilotlog7_expiry_v1' THEN
    collections := ARRAY['expiry'];
  ELSE
    RETURN false;
  END IF;

  ledger := public.pilotlog_snapshot_sync_ledger(uid, snapshot_gen);
  item_at := COALESCE(change_value->>'_updatedAt', '');

  FOREACH coll IN ARRAY collections LOOP
    deleted := NULL;
    specific := false;
    FOR entry IN
      SELECT value
      FROM jsonb_array_elements(ledger) value
      WHERE value->>'collection' = coll
        AND (
          value->>'recordId' = '*'
          OR value->>'recordId' = rec_id
          OR (
            COALESCE(change_value->>'sourceKey', '') <> ''
            AND value->>'sourceKey' = change_value->>'sourceKey'
          )
        )
      ORDER BY COALESCE(value->>'at', '')
    LOOP
      IF entry->>'action' = 'delete' THEN
        deleted := entry;
        specific := true;
      ELSIF entry->>'action' = 'delete-collection' THEN
        deleted := entry;
        specific := false;
      ELSIF entry->>'action' = 'restore162' THEN
        IF deleted IS NULL OR entry->>'recordId' = '*' THEN
          CONTINUE;
        END IF;
        entry_at := COALESCE(entry->>'at', '');
        IF entry_at <= COALESCE(deleted->>'at', '') THEN
          CONTINUE;
        END IF;
        IF COALESCE(entry->>'restoresEventId', '') <> ''
           AND entry->>'restoresEventId' IS DISTINCT FROM deleted->>'eventId' THEN
          CONTINUE;
        END IF;
        deleted := NULL;
        specific := false;
      END IF;
    END LOOP;

    IF deleted IS NOT NULL THEN
      IF NOT specific AND item_at > COALESCE(deleted->>'at', '') THEN
        CONTINUE;
      END IF;
      RETURN true;
    END IF;
  END LOOP;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_guard_snapshot_chunk()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  gen text;
  cur text;
  prev text;
  lease_gen text;
  lease_at timestamptz;
  lease_id text;
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.data->>'kind' = 'snapshot-chunk'
     AND NEW.data->>'kind' IS DISTINCT FROM 'snapshot-chunk' THEN
    RAISE EXCEPTION 'Conflict: snapshot kind is immutable' USING ERRCODE = '23505';
  END IF;
  IF COALESCE(NEW.data->>'kind','') IS DISTINCT FROM 'snapshot-chunk' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
    END IF;
    IF NEW.data->>'generation' IS DISTINCT FROM OLD.data->>'generation'
       OR NEW.data->>'section' IS DISTINCT FROM OLD.data->>'section'
       OR NEW.data->>'index' IS DISTINCT FROM OLD.data->>'index' THEN
      RAISE EXCEPTION 'Conflict: snapshot identity is immutable' USING ERRCODE = '23505';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(NEW.user_id::text));
  gen := NEW.data->>'generation';
  IF COALESCE(gen,'') = '' OR NEW.data->>'protocol' IS DISTINCT FROM 'db8' THEN
    RAISE EXCEPTION 'Invalid central database section manifest';
  END IF;

  SELECT data->'payload'->>'generation', data->'payload'->>'previousGeneration'
    INTO cur, prev
  FROM public.pilotlog_entries
  WHERE user_id = NEW.user_id AND data->>'kind' = 'active-meta';

  IF gen = cur OR gen = prev THEN
    RAISE EXCEPTION 'Conflict: published snapshot is immutable' USING ERRCODE = '23505';
  END IF;

  lease_id := 'db8:building:' || NEW.user_id::text;
  SELECT data->>'generation', updated_at INTO lease_gen, lease_at
  FROM public.pilotlog_entries
  WHERE id = lease_id AND user_id = NEW.user_id
  FOR UPDATE;

  IF lease_gen IS NOT NULL AND lease_gen IS DISTINCT FROM gen THEN
    IF COALESCE(lease_at, '-infinity'::timestamptz) < now() - interval '24 hours' THEN
      DELETE FROM public.pilotlog_entries
      WHERE user_id = NEW.user_id
        AND (
          (data->>'kind' = 'snapshot-chunk' AND data->>'generation' = lease_gen)
          OR id = lease_id
        );
      lease_gen := NULL;
    ELSE
      RAISE EXCEPTION 'Conflict: snapshot already in construction' USING ERRCODE = '23505';
    END IF;
  END IF;

  IF lease_gen IS NULL THEN
    INSERT INTO public.pilotlog_entries (id, user_id, updated_at, data)
    VALUES (
      lease_id,
      NEW.user_id,
      now(),
      jsonb_build_object('protocol','db8','kind','building-lease','generation',gen)
    );
  ELSE
    UPDATE public.pilotlog_entries
    SET updated_at = now(),
        data = jsonb_build_object('protocol','db8','kind','building-lease','generation',gen)
    WHERE id = lease_id AND user_id = NEW.user_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS pilotlog_guard_snapshot_chunk ON public.pilotlog_entries;
CREATE TRIGGER pilotlog_guard_snapshot_chunk
  BEFORE INSERT OR UPDATE ON public.pilotlog_entries
  FOR EACH ROW
  EXECUTE PROCEDURE public.pilotlog_guard_snapshot_chunk();

DROP FUNCTION IF EXISTS public.pilotlog_activate_v16(text, text, jsonb);

CREATE OR REPLACE FUNCTION public.pilotlog_activate_v16(
  pointer_id text,
  expected_generation text,
  new_meta jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  uid uuid := public.pilotlog_uid();
  current_generation text;
  current_payload jsonb;
  current_digests jsonb;
  current_previous text;
  keep_current text;
  keep_previous text;
  stored_devices jsonb := '{}'::jsonb;
  pointer_found boolean := false;
BEGIN
  IF pointer_id IS NULL OR pointer_id !~ '^db8:u:[0-9a-f]{16}:meta:active$' THEN
    RAISE EXCEPTION 'Missing cloud pointer';
  END IF;
  PERFORM public.pilotlog_validate_meta(new_meta);
  keep_current := new_meta->>'generation';
  IF COALESCE(new_meta->>'previousGeneration','') IS DISTINCT FROM COALESCE(expected_generation,'') THEN
    RAISE EXCEPTION 'Conflict: previous generation mismatch' USING ERRCODE = '23505';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(uid::text));
  PERFORM public.pilotlog_verify_snapshot(uid, new_meta);

  SELECT data->'payload'->>'generation', data->'payload', data->'payload'->'digests',
         data->'payload'->>'previousGeneration', COALESCE(data->'payload'->'devices','{}'::jsonb)
    INTO current_generation, current_payload, current_digests, current_previous, stored_devices
  FROM public.pilotlog_entries
  WHERE id = pointer_id AND user_id = uid
  FOR UPDATE;
  pointer_found := FOUND;
  stored_devices := COALESCE(stored_devices, '{}'::jsonb);
  current_payload := COALESCE(current_payload, '{}'::jsonb);

  IF pointer_found AND current_generation = keep_current THEN
    PERFORM public.pilotlog_prune_generations(uid, current_generation, current_previous);
    RETURN jsonb_build_object(
      'protocol', 162,
      'noop', true,
      'generation', current_generation,
      'revision', (current_payload->>'revision')::bigint,
      'payload', current_payload
    );
  END IF;

  IF NOT pointer_found THEN
    IF expected_generation IS NOT NULL AND expected_generation <> '' THEN
      RAISE EXCEPTION 'Conflict: central baseline is missing' USING ERRCODE = '23505';
    END IF;
    current_payload := new_meta || jsonb_build_object('devices', stored_devices);
    INSERT INTO public.pilotlog_entries (id, user_id, updated_at, data)
    VALUES (
      pointer_id,
      uid,
      now(),
      jsonb_build_object('protocol','db8','kind','active-meta','payload', current_payload)
    );
    keep_previous := NULL;
  ELSE
    IF COALESCE(current_generation,'') IS DISTINCT FROM COALESCE(expected_generation,'') THEN
      RAISE EXCEPTION 'Conflict: central generation changed' USING ERRCODE = '23505';
    END IF;
    IF current_digests = new_meta->'digests' AND current_generation IS NOT NULL THEN
      PERFORM public.pilotlog_prune_generations(uid, current_generation, current_previous);
      RETURN jsonb_build_object(
        'protocol', 162,
        'noop', true,
        'generation', current_generation,
        'revision', (current_payload->>'revision')::bigint,
        'payload', current_payload
      );
    END IF;
    PERFORM public.pilotlog_assert_deltas_incorporated(uid, current_generation, keep_current);
    keep_previous := current_generation;
    current_payload := new_meta || jsonb_build_object('devices', stored_devices, 'previousGeneration', keep_previous);
    UPDATE public.pilotlog_entries
    SET data = jsonb_build_object('protocol','db8','kind','active-meta','payload', current_payload),
        updated_at = now()
    WHERE id = pointer_id AND user_id = uid;
  END IF;

  PERFORM public.pilotlog_prune_generations(uid, keep_current, keep_previous);
  RETURN jsonb_build_object(
    'protocol', 162,
    'noop', false,
    'generation', keep_current,
    'revision', (current_payload->>'revision')::bigint,
    'payload', current_payload
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_delta162(
  pointer_id text,
  generation_id text DEFAULT NULL,
  after_seq bigint DEFAULT 0,
  changes jsonb DEFAULT '[]'::jsonb,
  probe boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  uid uuid := public.pilotlog_uid();
  active_generation text;
  change jsonb;
  change_key text;
  change_value jsonb;
  change_hash jsonb;
  change_base bigint;
  current_rev bigint;
  current_hash jsonb;
  current_value jsonb;
  new_rev bigint;
  new_seq bigint;
  head_id text;
  log_id text;
  applied boolean;
  acks jsonb := '[]'::jsonb;
  page jsonb := '[]'::jsonb;
BEGIN
  IF probe IS TRUE THEN
    RETURN jsonb_build_object('protocol', 162);
  END IF;

  IF pointer_id IS NULL OR pointer_id !~ '^db8:u:[0-9a-f]{16}:meta:active$' THEN
    RAISE EXCEPTION 'Missing cloud pointer';
  END IF;
  IF changes IS NULL OR jsonb_typeof(changes) <> 'array' THEN
    RAISE EXCEPTION 'Invalid sync acknowledgement';
  END IF;
  IF after_seq IS NULL OR after_seq < 0 THEN
    RAISE EXCEPTION 'Invalid delta sequence';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(uid::text));

  SELECT data->'payload'->>'generation' INTO active_generation
  FROM public.pilotlog_entries
  WHERE id = pointer_id AND user_id = uid
  FOR UPDATE;

  IF NOT FOUND OR COALESCE(active_generation,'') = '' THEN
    RAISE EXCEPTION 'Conflict: central baseline is missing' USING ERRCODE = '23505';
  END IF;
  IF generation_id IS DISTINCT FROM active_generation THEN
    RAISE EXCEPTION 'Conflict: central generation changed' USING ERRCODE = '23505';
  END IF;

  FOR change IN SELECT value FROM jsonb_array_elements(changes)
  LOOP
    change_key := change->>'key';
    IF change_key IS NULL OR change_key = '' THEN
      RAISE EXCEPTION 'Integrity: invalid delta';
    END IF;
    BEGIN
      IF jsonb_typeof(change_key::jsonb) <> 'array' OR jsonb_array_length(change_key::jsonb) <> 2 THEN
        RAISE EXCEPTION 'Integrity: invalid delta %', change_key;
      END IF;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Integrity: invalid delta %', change_key;
    END;
    IF NOT (change ? 'value') THEN
      RAISE EXCEPTION 'Integrity: invalid delta %', change_key;
    END IF;
    change_value := change->'value';
    change_hash := change->'hash';
    change_base := COALESCE((change->>'base')::bigint, -1);
    IF change_base < 0 THEN
      RAISE EXCEPTION 'Invalid record revision';
    END IF;
    IF (change_value IS NULL OR jsonb_typeof(change_value) = 'null') THEN
      IF change_hash IS NOT NULL AND jsonb_typeof(change_hash) <> 'null' THEN
        RAISE EXCEPTION 'Integrity: invalid delta %', change_key;
      END IF;
      change_value := 'null'::jsonb;
      change_hash := 'null'::jsonb;
    ELSIF change_hash IS NULL OR jsonb_typeof(change_hash) = 'null' OR jsonb_typeof(change_hash) <> 'string' THEN
      RAISE EXCEPTION 'Integrity: invalid delta %', change_key;
    END IF;

    -- SY-03: after compaction a lagging device may send base=0; persistent delete
    -- identity in the active snapshot still blocks resurrection writes.
    IF change_value IS DISTINCT FROM 'null'::jsonb
       AND public.pilotlog_persistent_delete_blocks(uid, active_generation, change_key, change_value) THEN
      RAISE EXCEPTION 'Conflict: deleted identity' USING ERRCODE = '23505';
    END IF;

    SELECT COALESCE((data->>'rev')::bigint, 0), data->'hash', data->'value'
      INTO current_rev, current_hash, current_value
    FROM public.pilotlog_entries
    WHERE user_id = uid
      AND data->>'kind' = 'delta162'
      AND data->>'key' = change_key
    FOR UPDATE;
    IF NOT FOUND THEN
      current_rev := 0;
      current_hash := NULL;
      current_value := NULL;
    END IF;

    applied := false;
    IF current_rev = change_base + 1
       AND current_hash IS NOT DISTINCT FROM change_hash
       AND current_value IS NOT DISTINCT FROM change_value THEN
      new_rev := current_rev;
      applied := true;
    ELSIF current_rev = change_base
       AND current_rev > 0
       AND current_hash IS NOT DISTINCT FROM change_hash
       AND current_value IS NOT DISTINCT FROM change_value THEN
      new_rev := current_rev;
      applied := true;
    ELSIF current_rev IS DISTINCT FROM change_base THEN
      RAISE EXCEPTION 'Conflict: record revision' USING ERRCODE = '23505';
    END IF;

    IF NOT applied THEN
      new_rev := change_base + 1;
      SELECT COALESCE(MAX((data->>'seq')::bigint), 0) + 1 INTO new_seq
      FROM public.pilotlog_entries
      WHERE user_id = uid
        AND data->>'kind' = 'delta162-log'
        AND data->>'generation' = active_generation;

      head_id := 'db8:dh:' || uid::text || ':' || encode(digest(convert_to(change_key, 'UTF8'), 'sha256'), 'hex');
      log_id := 'db8:dl:' || uid::text || ':' || active_generation || ':' || new_seq::text;

      INSERT INTO public.pilotlog_entries (id, user_id, updated_at, data)
      VALUES (
        head_id, uid, now(),
        jsonb_set(jsonb_set(
          jsonb_build_object(
            'protocol','db8','kind','delta162','generation',active_generation,
            'key',change_key,'rev',new_rev,'seq',new_seq
          ), '{value}', change_value, true), '{hash}', change_hash, true)
      )
      ON CONFLICT (id) DO UPDATE
      SET updated_at = now(),
          data = jsonb_set(jsonb_set(
            jsonb_build_object(
              'protocol','db8','kind','delta162','generation',active_generation,
              'key',change_key,'rev',new_rev,'seq',new_seq
            ), '{value}', change_value, true), '{hash}', change_hash, true);

      INSERT INTO public.pilotlog_entries (id, user_id, updated_at, data)
      VALUES (
        log_id, uid, now(),
        jsonb_set(jsonb_set(
          jsonb_build_object(
            'protocol','db8','kind','delta162-log','generation',active_generation,
            'key',change_key,'rev',new_rev,'seq',new_seq
          ), '{value}', change_value, true), '{hash}', change_hash, true)
      );
    END IF;

    acks := acks || jsonb_build_array(
      jsonb_set(jsonb_build_object('key', change_key, 'rev', new_rev), '{hash}', change_hash, true)
    );
  END LOOP;

  SELECT COALESCE(jsonb_agg(item ORDER BY seq), '[]'::jsonb) INTO page
  FROM (
    SELECT
      (data->>'seq')::bigint AS seq,
      jsonb_set(jsonb_set(
        jsonb_build_object(
          'key', data->>'key',
          'seq', (data->>'seq')::bigint,
          'rev', (data->>'rev')::bigint
        ), '{value}', data->'value', true), '{hash}', data->'hash', true) AS item
    FROM public.pilotlog_entries
    WHERE user_id = uid
      AND data->>'kind' = 'delta162-log'
      AND data->>'generation' = active_generation
      AND (data->>'seq')::bigint > after_seq
    ORDER BY (data->>'seq')::bigint
    LIMIT 40
  ) listed;

  RETURN jsonb_build_object('protocol', 162, 'page', page, 'acks', acks);
END;
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_cloud_health()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  uid uuid := public.pilotlog_uid();
  keep_current text;
  keep_previous text;
  snapshot_chunks bigint;
  generations bigint;
  building bigint;
  delta_heads bigint;
  delta_logs bigint;
  payload_bytes bigint;
  log_bytes bigint;
BEGIN
  SELECT data->'payload'->>'generation', data->'payload'->>'previousGeneration'
    INTO keep_current, keep_previous
  FROM public.pilotlog_entries
  WHERE user_id = uid AND data->>'kind' = 'active-meta';
  SELECT COUNT(*) FILTER (WHERE data->>'kind' = 'snapshot-chunk'),
         COUNT(DISTINCT data->>'generation') FILTER (WHERE data->>'kind' = 'snapshot-chunk'),
         COUNT(*) FILTER (WHERE data->>'kind' = 'snapshot-chunk' AND data->>'generation' IS DISTINCT FROM keep_current AND data->>'generation' IS DISTINCT FROM keep_previous),
         COUNT(*) FILTER (WHERE data->>'kind' = 'delta162'),
         COUNT(*) FILTER (WHERE data->>'kind' = 'delta162-log'),
         COALESCE(SUM(pg_column_size(data)) FILTER (WHERE data->>'kind' = 'snapshot-chunk'), 0),
         COALESCE(SUM(pg_column_size(data)) FILTER (WHERE data->>'kind' IN ('delta162','delta162-log')), 0)
    INTO snapshot_chunks, generations, building, delta_heads, delta_logs, payload_bytes, log_bytes
  FROM public.pilotlog_entries
  WHERE user_id = uid;
  RETURN jsonb_build_object(
    'protocol', 162,
    'generation', keep_current,
    'previousGeneration', keep_previous,
    'snapshotChunks', snapshot_chunks,
    'generations', generations,
    'buildingChunks', building,
    'deltaHeads', delta_heads,
    'deltaLogs', delta_logs,
    'snapshotBytes', payload_bytes,
    'deltaBytes', log_bytes,
    'shouldCompact', (delta_logs > 2000 OR log_bytes > 8388608)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.pilotlog_wipe_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  uid uuid := public.pilotlog_uid();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(uid::text));
  DELETE FROM public.pilotlog_entries WHERE user_id = uid;
END;
$$;

REVOKE ALL ON FUNCTION public.pilotlog_uid() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_validate_meta(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_snapshot_section_items(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_verify_snapshot(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_delta_incorporated(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_assert_deltas_incorporated(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_prune_generations(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_gc_building() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_snapshot_sync_ledger(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_persistent_delete_blocks(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_guard_snapshot_chunk() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_activate_v16(text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_delta162(text, text, bigint, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_cloud_health() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilotlog_wipe_account() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pilotlog_activate_v16(text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pilotlog_delta162(text, text, bigint, jsonb, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pilotlog_cloud_health() TO authenticated;
GRANT EXECUTE ON FUNCTION public.pilotlog_gc_building() TO authenticated;
GRANT EXECUTE ON FUNCTION public.pilotlog_wipe_account() TO authenticated;

NOTIFY pgrst, 'reload schema';

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('pilotlog-expiry', 'pilotlog-expiry', false, 20971520, ARRAY['image/jpeg','image/png','image/webp','application/pdf']),
  ('pilotlog-payslips', 'pilotlog-payslips', false, 20971520, ARRAY['application/json','application/pdf','application/octet-stream'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS pilotlog_expiry_select ON storage.objects;
DROP POLICY IF EXISTS pilotlog_expiry_insert ON storage.objects;
DROP POLICY IF EXISTS pilotlog_expiry_update ON storage.objects;
DROP POLICY IF EXISTS pilotlog_expiry_delete ON storage.objects;
DROP POLICY IF EXISTS pilotlog_payslips_select ON storage.objects;
DROP POLICY IF EXISTS pilotlog_payslips_insert ON storage.objects;
DROP POLICY IF EXISTS pilotlog_payslips_update ON storage.objects;
DROP POLICY IF EXISTS pilotlog_payslips_delete ON storage.objects;

CREATE POLICY pilotlog_expiry_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'pilotlog-expiry' AND split_part(name, '/', 1) = auth.uid()::text);
CREATE POLICY pilotlog_expiry_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'pilotlog-expiry' AND split_part(name, '/', 1) = auth.uid()::text);
CREATE POLICY pilotlog_expiry_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'pilotlog-expiry' AND split_part(name, '/', 1) = auth.uid()::text)
  WITH CHECK (bucket_id = 'pilotlog-expiry' AND split_part(name, '/', 1) = auth.uid()::text);
CREATE POLICY pilotlog_expiry_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'pilotlog-expiry' AND split_part(name, '/', 1) = auth.uid()::text);

CREATE POLICY pilotlog_payslips_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'pilotlog-payslips' AND split_part(name, '/', 1) = auth.uid()::text);
CREATE POLICY pilotlog_payslips_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'pilotlog-payslips' AND split_part(name, '/', 1) = auth.uid()::text);
CREATE POLICY pilotlog_payslips_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'pilotlog-payslips' AND split_part(name, '/', 1) = auth.uid()::text)
  WITH CHECK (bucket_id = 'pilotlog-payslips' AND split_part(name, '/', 1) = auth.uid()::text);
CREATE POLICY pilotlog_payslips_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'pilotlog-payslips' AND split_part(name, '/', 1) = auth.uid()::text);
