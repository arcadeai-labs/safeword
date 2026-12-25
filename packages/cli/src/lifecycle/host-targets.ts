export interface HostRelease {
  agent: string;
  version: string;
  runtimes: readonly string[];
  delivery_variants?: readonly string[];
}

// Portable workflows run once per runtime, even when it has multiple deliveries.
export function hostRuntimes(releases: readonly HostRelease[]) {
  return releases.flatMap(release => release.runtimes.map(runtime => ({ release, runtime })));
}

export function hostTargets(releases: readonly HostRelease[]) {
  return hostRuntimes(releases).flatMap(({ release, runtime }) =>
    (release.delivery_variants ?? ['native']).map(delivery => ({
      agent: release.agent,
      version: release.version,
      runtime,
      delivery,
    })),
  );
}
