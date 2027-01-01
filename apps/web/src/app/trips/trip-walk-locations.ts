import { clock, type hotelWalkDetails } from './trip-walk-calendar';
import type { WalkingOption } from './trip-walk-rebuild';

// OSM, 2026-12-27. Entrance → Arch, Singing Bridge → entrance. See trips-hotel-walk-locations/routes.md.
const entrances = [
  { key: 'moika', name: 'Гранд Отель Мойка 22', address: 'Набережная реки Мойки, 22', toArch: 290, fromBridge: 50 },
  { key: 'forum', name: 'Невский Форум', address: 'Невский проспект, 69', toArch: 2350, fromBridge: 2440 },
] as const;

export type EntranceKey = (typeof entrances)[number]['key'];
export type WalkLocation = NonNullable<ReturnType<typeof compareLocations>>[number];

type Period = { walk: ReturnType<typeof hotelWalkDetails>; issue?: string };

type Window = { leave: number; deadline: number; label: string };

function daytime({ walk }: Period): Window | undefined {
  if (!walk) return;
  const deadline = walk.schedule.returnMinute + walk.gap;
  const appointment = deadline < (walk.schedule.pickupMinute ?? walk.until);
  return {
    leave: walk.schedule.leaveMinute,
    deadline,
    label: appointment ? walk.endLabel : walk.endLabel + ' в ' + clock(deadline),
  };
}

export function compareLocations(
  periods: Period[],
  prior: WalkingOption,
  evening: Pick<Window, 'leave' | 'deadline'> | undefined,
  eveningIssue?: string,
) {
  if (!evening && !periods.some((p) => p.walk)) return;
  const route = prior.days[0];
  for (const day of [route, ...periods.flatMap(({ walk }) => (walk ? [walk.day] : []))]) {
    const stops = day.stops;
    if (
      stops.length !== 2 ||
      stops[0].id !== 'spb-general-staff' ||
      stops[1].id !== 'spb-pevchesky-bridge' ||
      stops.some((s) => s.accessHoursKnown) ||
      day.programmeMinutes !== route.programmeMinutes ||
      stops[1].walkFromPreviousMinutes !== route.stops[1].walkFromPreviousMinutes
    )
      return;
  }

  const between = route.stops[1].walkFromPreviousMinutes;
  const windows = [
    { slot: daytime(periods[0]), issue: periods[0].issue },
    {
      slot: evening && {
        ...evening,
        label: evening.deadline < 1200 ? 'до записи в ' + clock(evening.deadline) : 'к 20:00',
      },
      issue: eveningIssue,
    },
    { slot: daytime(periods[1]), issue: periods[1].issue },
  ];
  const reference = {
    key: 'saved' as const,
    name: prior.hotel.name,
    address: 'Ваша гостиница · условная дорога',
    toArch: null,
    fromBridge: null,
  };
  return [...entrances, reference].map((hotel) => {
    const out = hotel.toArch === null ? prior.hotelToWalkMinutes : Math.ceil(hotel.toArch / 45);
    const back = hotel.fromBridge === null ? prior.walkToHotelMinutes : Math.ceil(hotel.fromBridge / 45);
    const duration = out + route.programmeMinutes + back;
    const days = windows.map(({ slot, issue }) => {
      if (!slot) return { issue };
      // Hold the checked departure fixed, including any earlier appointments.
      const { leave, deadline, label } = slot;
      const end = leave + duration;
      return {
        result: {
          leave,
          end,
          deadline,
          margin: deadline - end,
          label,
        },
      };
    });
    return { ...hotel, out, back, between, duration, walking: out + between + back, days };
  });
}
