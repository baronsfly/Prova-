-- NEXAU Fase B — delete only synthetic collaudo identities created by phase-a/phase-b tests.
-- Does not touch operational accounts. Does not touch the frozen 16.12 cloud.

BEGIN;

DELETE FROM storage.objects
WHERE bucket_id IN ('pilotlog-expiry', 'pilotlog-payslips')
  AND (
    name LIKE '%/exp-synthetic/%'
    OR owner IN (
      SELECT id FROM auth.users
      WHERE email LIKE 'nexau.phasea.%@gmail.com'
         OR email LIKE 'nexau.phaseb.%@gmail.com'
         OR COALESCE(raw_user_meta_data->>'full_name','') IN ('NEXAU Phase A', 'NEXAU Phase B')
    )
  );

DELETE FROM public.pilotlog_entries
WHERE user_id IN (
  SELECT id FROM auth.users
  WHERE email LIKE 'nexau.phasea.%@gmail.com'
     OR email LIKE 'nexau.phaseb.%@gmail.com'
     OR COALESCE(raw_user_meta_data->>'full_name','') IN ('NEXAU Phase A', 'NEXAU Phase B')
);

DELETE FROM auth.users
WHERE email LIKE 'nexau.phasea.%@gmail.com'
   OR email LIKE 'nexau.phaseb.%@gmail.com'
   OR COALESCE(raw_user_meta_data->>'full_name','') IN ('NEXAU Phase A', 'NEXAU Phase B');

COMMIT;
