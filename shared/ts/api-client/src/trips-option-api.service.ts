import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, timeout } from 'rxjs';
import { parseTripsJson, TripsContractError, tripBound, tripGuid, tripRecord } from './trips.decoder';
import type { TripBrief } from './trips.types';
import {
  decodeComparisonAvailability,
  decodeOptionEnvelope,
  decodeSavedTripOption,
  decodeTripComparison,
  decodeTripOptionAvailability,
  type TripComparison,
  type TripComparisonAvailability,
  type TripHotelEvent,
  type TripHotelWalkRequest,
  type TripMeetingFlexibility,
  type TripOptionAvailability,
} from './trips-option.decoder';

function options(token: string | null) {
  let headers = new HttpHeaders({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json' });
  if (token !== null) headers = headers.set('Authorization', 'Bearer ' + token);
  return {
    headers,
    transferCache: false,
    cache: 'no-store' as const,
    responseType: 'text' as const,
    observe: 'response' as const,
  };
}
export interface TripWalkRebuild {
  flightId: string;
  hotelId: string;
  pinned: string[];
  excluded: string[];
  walkDates: string[];
  hotelEvent?: TripHotelEvent;
  source?: {
    tripId: string;
    revision: string;
    eventBlockId?: string;
    hotelBlockIds?: string[];
    walkAfterBlockId?: string;
    flexibility?: TripMeetingFlexibility;
    beforeCheckIn?: TripHotelWalkRequest;
    afterCheckout?: TripHotelWalkRequest;
    evening?: TripHotelWalkRequest;
  };
}

// decodeTripComparison already checks dates, stop order and each visit within its
// returned window. A rebuild must also fit the actual local stay and transfers.
function fitsWalkSchedule(
  option: NonNullable<TripComparison['items'][number]['preview']['option']>,
  december: boolean,
) {
  const { flight, hotel, arrivalTransferMinutes, departureTransferMinutes } = option;
  const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const local = (iso: string) => minute(iso.slice(11, 16));
  const checkIn = local(hotel.checkInAt);
  const checkOut = local(hotel.checkOutAt);
  if (
    checkIn < local(flight.outbound.arrivesAt) + arrivalTransferMinutes ||
    checkOut > local(flight.inbound.departsAt) - departureTransferMinutes
  )
    return false;

  // October uses 20 minutes in both directions. The December allowances
  // are maxima across walking days, with the shortest approach 720 m at 45 m/min.
  const minimum = december ? 16 : 20;
  let toFirst = 0,
    fromLast = 0;
  for (const day of option.days) {
    if (!day.stops.length && (day.date !== option.hotelEvent?.date || !day.windowStart)) continue;
    if (!day.windowStart || !day.windowEnd) return false;
    let start = Math.max(600, day.date === hotel.checkInAt.slice(0, 10) ? checkIn : 0);
    let end = Math.min(1080, day.date === hotel.checkOutAt.slice(0, 10) ? checkOut : 1440);
    if (option.evening && day.date === hotel.checkInAt.slice(0, 10)) {
      start = Math.max(start, option.evening.leaveMinute);
      end = option.evening.returnMinute;
    }
    if (option.morning && day.date === hotel.checkInAt.slice(0, 10)) {
      start = Math.max(600, option.morning.dropEndMinute ?? option.morning.arrivalMinute);
      end = Math.min(end, option.morning.pickupMinute ?? checkIn);
    }
    if (option.afterCheckout && day.date === hotel.checkOutAt.slice(0, 10)) {
      start = Math.max(start, option.afterCheckout.dropEndMinute ?? checkOut);
      end = Math.min(1080, option.afterCheckout.pickupMinute ?? option.afterCheckout.airportMinute - 15);
    }
    const event = option.hotelEvent;
    if (event?.date === day.date) {
      if (day.windowEnd <= event.start) end = Math.min(end, minute(event.start));
      else if (day.windowStart >= event.end) start = Math.max(start, minute(event.end));
      else return false;
    }
    const approach = minute(day.windowStart) - start;
    const back = end - minute(day.windowEnd);
    if (approach < minimum || back < minimum) return false;
    if (day.stops.length) {
      toFirst = Math.max(toFirst, approach);
      fromLast = Math.max(fromLast, back);
    }
  }
  return december
    ? toFirst === option.hotelToWalkMinutes && fromLast === option.walkToHotelMinutes
    : option.hotelToWalkMinutes === minimum && option.walkToHotelMinutes === minimum;
}

@Injectable({ providedIn: 'root' })
export class TripsOptionApiService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/trips/option-preview';
  private readonly comparisons = '/api/trips/option-comparison';
  comparisonAvailability(token: string | null) {
    return this.http.get(this.comparisons + '/availability', options(token)).pipe(
      timeout(5500),
      map((r) => {
        if (r.status !== 200 || r.body === null) throw new TripsContractError();
        return decodeComparisonAvailability(parseTripsJson(r.body, 2048));
      }),
    );
  }
  compare(brief: TripBrief, discovery: TripComparisonAvailability, token: string | null) {
    return this.http.post(this.comparisons, { brief }, options(token)).pipe(
      timeout(5500),
      map((r) => {
        if (r.status !== 200 || r.body === null) throw new TripsContractError();
        return decodeTripComparison(r.body, brief, discovery);
      }),
    );
  }
  rebuild(brief: TripBrief, walk: TripWalkRebuild, discovery: TripComparisonAvailability, token: string | null) {
    return this.http.post(this.comparisons + '/rebuild', { brief, walk }, options(token)).pipe(
      timeout(5500),
      map((r): TripComparison => {
        if (r.status !== 200 || r.body === null) throw new TripsContractError();
        const result = decodeTripComparison(
          r.body,
          brief,
          discovery,
          walk.hotelEvent,
          walk.source?.flexibility,
          walk.source?.beforeCheckIn,
          walk.source?.afterCheckout,
          walk.source?.evening,
        );
        if (result.outcome !== 'options') return result;
        const option = result.items[0]?.preview.option;
        if (
          !option ||
          result.items.length !== 1 ||
          option.flight.id !== walk.flightId ||
          option.hotel.id !== walk.hotelId ||
          !fitsWalkSchedule(option, discovery.profileId === 'compare-spb-december-2026')
        )
          throw new TripsContractError();
        const stops = new Set(option.days.flatMap((day) => day.stops.map((stop) => stop.id)));
        if (
          walk.pinned.some((id) => !stops.has(id)) ||
          walk.excluded.some((id) => stops.has(id)) ||
          walk.walkDates.some((date) => !option.days.some((day) => day.date === date && day.stops.length))
        )
          throw new TripsContractError();
        return result;
      }),
    );
  }
  availability(token: string | null) {
    return this.http.get(this.url + '/availability', options(token)).pipe(
      timeout(5500),
      map((r) => {
        if (r.status !== 200 || r.body === null) throw new TripsContractError();
        return decodeTripOptionAvailability(parseTripsJson(r.body, 2048));
      }),
    );
  }
  preview(brief: TripBrief, discovery: TripOptionAvailability, token: string | null) {
    const request = options(token);
    request.headers = request.headers.set('X-Trips-Option-Save', '1');
    return this.http.post(this.url, { brief }, request).pipe(
      timeout(5500),
      map((r) => {
        if (r.status !== 200 || r.body === null) throw new TripsContractError();
        return decodeOptionEnvelope(r.body, brief, discovery);
      }),
    );
  }
}
export type TripSavedExpenseEstimates = Readonly<{ meals?: string; transfers?: string }>;

@Injectable({ providedIn: 'root' })
export class TripsSavedOptionsApiService {
  private readonly http = inject(HttpClient);
  save(
    selectionToken: string,
    title: string | undefined,
    expectedId: string,
    token: string | null,
    expenseEstimates?: TripSavedExpenseEstimates,
    walkDates?: string[],
  ) {
    const body = {
      ...(walkDates?.length ? { walkDates } : {}),
      selectionToken,
      ...(title !== undefined ? { title } : {}),
      ...(expenseEstimates !== undefined ? { expenseEstimates } : {}),
    };
    return this.write(body, expectedId, token);
  }
  revise(selectionToken: string, revisionAction: 'apply' | 'copy', expectedId: string, token: string | null) {
    return this.write({ selectionToken, revisionAction }, expectedId, token);
  }
  private write(body: object, expectedId: string, token: string | null) {
    tripBound(body);
    return this.http.post('/api/trips/saved-options', body, options(token)).pipe(
      timeout(10000),
      map((r) => {
        if ((r.status !== 201 && r.status !== 200) || r.body === null) throw new TripsContractError();
        const id = tripGuid(tripRecord(parseTripsJson(r.body, 1024), ['tripId'])['tripId']);
        if (id !== expectedId) throw new TripsContractError();
        return id;
      }),
    );
  }
  read(id: string, token: string | null) {
    return this.http.get(`/api/trips/${tripGuid(id)}/saved-option`, options(token)).pipe(
      timeout(5500),
      map((r) => {
        if (r.status !== 200 || r.body === null) throw new TripsContractError();
        const saved = decodeSavedTripOption(parseTripsJson(r.body, 128 * 1024));
        return saved && r.headers.get('X-Trips-Rebuild') === '1' ? { ...saved, canRebuild: true } : saved;
      }),
    );
  }
}
