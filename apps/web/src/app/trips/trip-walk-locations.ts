import type { hotelWalkDetails } from './trip-walk-calendar';

// OSM, 2026-12-27. Entrance → Arch, Singing Bridge → entrance. See trips-hotel-walk-locations/routes.md.
const entrances = [
  { name: 'Гранд Отель Мойка 22', address: 'Набережная реки Мойки, 22', toArch: 290, fromBridge: 50 },
  { name: 'Невский Форум', address: 'Невский проспект, 69', toArch: 2350, fromBridge: 2440 },
];

type Period = { walk: ReturnType<typeof hotelWalkDetails>; issue?: string };

export function compareLocations(periods: Period[]) {
  const route = periods.find((p) => p.walk)?.walk?.day;
  if (!route) return;
  for (const { walk } of periods) {
    if (!walk) continue;
    const stops = walk.day.stops;
    if (
      stops.length !== 2 ||
      stops[0].id !== 'spb-general-staff' ||
      stops[1].id !== 'spb-pevchesky-bridge' ||
      stops.some((s) => s.accessHoursKnown) ||
      walk.day.programmeMinutes !== route.programmeMinutes
    )
      return;
  }

  const between = route.stops[1].walkFromPreviousMinutes;
  return entrances.map((hotel) => {
    const out = Math.ceil(hotel.toArch / 45);
    const back = Math.ceil(hotel.fromBridge / 45);
    const duration = out + route.programmeMinutes + back;
    const days = periods.map(({ walk, issue }) => {
      if (!walk) return { issue };
      // Hold the checked departure fixed, including any earlier appointments.
      const leave = walk.schedule.leaveMinute;
      const deadline = walk.schedule.returnMinute + walk.gap;
      const end = leave + duration;
      return {
        result: {
          leave,
          end,
          deadline,
          margin: deadline - end,
          label: walk.endLabel,
          appointment: deadline < (walk.schedule.pickupMinute ?? walk.until),
        },
      };
    });
    return { ...hotel, out, back, between, duration, walking: out + between + back, days };
  });
}
