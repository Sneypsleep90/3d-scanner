import id3016 from '../../examples/hikrobot-id3016xm-12m-profile.json'
import id5200 from '../../examples/hikrobot-id5200m-profile.json'
import { parseProfile, type ScannerProfile } from '../types/config'

/** Fill new catalog entries without overwriting installed or edited specifications. */
export function withBuiltinProfiles(profiles: ScannerProfile[]): ScannerProfile[] {
  const existing = new Set(profiles.map((profile) => profile.id))
  return [
    ...profiles,
    ...[id3016, id5200]
      .map((value) => parseProfile(value))
      .filter((profile) => !existing.has(profile.id)),
  ]
}
