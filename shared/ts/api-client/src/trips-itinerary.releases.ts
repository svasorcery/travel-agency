export const tripItineraryReleases = {
  moscow: {
    datasetId: 'moscow-outdoor',
    version: '1',
    hash: '631fd5cd9650e3228af87ef8a31219d7ea59a2e4af42bc4328453f32268ffb08',
    sourceUrl: 'https://download.bbbike.org/osm/bbbike/Moscow/Moscow.osm.gz',
    profile: 'profile-v1',
    offer: '/trips-data/moscow-outdoor/1/moscow-v1.manifest.json',
    bounds: [55.72, 37.57, 55.78, 37.66],
  },
  'saint-petersburg': {
    datasetId: 'saint-petersburg-outdoor',
    version: '1',
    hash: 'dd128fa989936720b2e5cd0893a658b4878c49b4be99ba6aad5c89dfe91a3d12',
    sourceUrl: 'https://download.bbbike.org/osm/bbbike/SanktPetersburg/SanktPetersburg.osm.gz',
    profile: 'spb-outdoor-profile-v1',
    offer: '/trips-data/saint-petersburg-outdoor/1/saint-petersburg-v1.manifest.json',
    bounds: [59.923, 30.29, 59.947, 30.346],
  },
} as const;
export type TripItineraryCity = keyof typeof tripItineraryReleases;

export const saintPetersburgItineraryV2 = {
  ...tripItineraryReleases['saint-petersburg'],
  version: '2',
  hash: '90687ca80b09bad874399c680d1a913e681156c40e83ccd2dc10806351fa15f9',
  offer: '/trips-data/saint-petersburg-outdoor/2/saint-petersburg-v1.manifest.json',
} as const;

export function findTripItineraryRelease(city: TripItineraryCity, version: unknown, hash: unknown) {
  const legacy = tripItineraryReleases[city];
  if (legacy.version === version && legacy.hash === hash) return legacy;
  const current = saintPetersburgItineraryV2;
  return city === 'saint-petersburg' && current.version === version && current.hash === hash ? current : null;
}

export function tripItineraryDataOffer(
  destinationId: string,
  advertised?: { datasetVersion: string; datasetHash: string },
): string | null {
  if (destinationId !== 'moscow' && destinationId !== 'saint-petersburg') return null;
  if (!advertised) return tripItineraryReleases[destinationId].offer;
  return findTripItineraryRelease(destinationId, advertised.datasetVersion, advertised.datasetHash)?.offer ?? null;
}
