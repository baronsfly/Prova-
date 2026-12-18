/**
 * DB-01 — one operational identifier per equivalent Entry field.
 * Shared keys stay identical across editors; labels vary by activity context.
 * Distinct meanings stay distinct (name vs role vs PIC minutes; Trip vs Flight archives).
 * Historical `location` is read-compatible until migration is decided — not a second write key.
 */

export const ENTRY_COMMON_FIELDS=Object.freeze({
  dep:Object.freeze({
    key:'dep',
    labels:Object.freeze({
      Flight:'From',
      Simulator:'Location',
      'Ground Duty':'Location',
      Standby:'Location',
      Positioning:'From',
      default:'From'
    })
  }),
  arr:Object.freeze({
    key:'arr',
    labels:Object.freeze({default:'To'})
  }),
  type:Object.freeze({
    key:'type',
    labels:Object.freeze({
      Flight:'Aircraft Type',
      Simulator:'SIM Type',
      default:'Aircraft Type'
    })
  }),
  reg:Object.freeze({
    key:'reg',
    labels:Object.freeze({
      Flight:'Aircraft ID',
      Simulator:'SIM Registration',
      default:'Aircraft ID'
    })
  }),
  schedOut:Object.freeze({
    key:'schedOut',
    labels:Object.freeze({
      Flight:'Schedule OUT',
      Positioning:'Start',
      default:'Schedule OUT'
    })
  }),
  schedIn:Object.freeze({
    key:'schedIn',
    labels:Object.freeze({
      Flight:'Schedule IN',
      Positioning:'End',
      default:'Schedule IN'
    })
  }),
  onDuty:Object.freeze({
    key:'onDuty',
    labels:Object.freeze({
      Flight:'On Duty',
      default:'Duty On'
    })
  }),
  offDuty:Object.freeze({
    key:'offDuty',
    labels:Object.freeze({
      Flight:'Off Duty',
      default:'Duty Off'
    })
  }),
  credit:Object.freeze({
    key:'credit',
    labels:Object.freeze({default:'Credit Hours'})
  })
});

export const ENTRY_COMMON_FIELD_KEYS=Object.freeze(Object.keys(ENTRY_COMMON_FIELDS));

/** Place for Simulator / Ground / Standby is `dep`. Legacy `location` is read-only until migration. */
export function entryPlaceValue(row={}){
  const dep=String(row.dep||'').trim();
  if(dep)return dep;
  return String(row.location||'').trim();
}

export function entryFieldLabel(key,dutyType=''){
  const def=ENTRY_COMMON_FIELDS[key];
  if(!def)return key;
  const type=String(dutyType||'').trim();
  return def.labels[type]||def.labels.default||key;
}
