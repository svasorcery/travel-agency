import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { catchError, map, throwError, timeout } from 'rxjs';
import { TripsContractError } from './trips.decoder';
import { parseTripBriefJson } from './trips-brief.decoder';
import { briefHttpOptions, TripsBriefRequestError } from './trips-brief-api.service';
import {
  decodeTripRulesAvailability,
  decodeTripRulesCandidate,
  type TripRulesRequest,
  tripRulesRequest,
} from './trips-rules.decoder';

@Injectable({ providedIn: 'root' })
export class TripsRulesApiService {
  private readonly http = inject(HttpClient);
  private readonly platform = inject(PLATFORM_ID);
  private readonly url = '/api/trips/rule-based-brief';
  availability(token: string | null) {
    if (!isPlatformBrowser(this.platform)) throw new TripsBriefRequestError('unavailable');
    return this.http.get(this.url + '/availability', briefHttpOptions(token)).pipe(
      timeout(5500),
      map((r) => {
        if (r.status !== 200 || r.body === null) throw new TripsContractError();
        return decodeTripRulesAvailability(parseTripBriefJson(r.body, 2048));
      }),
      catchError((e) => throwError(() => TripsBriefRequestError.from(e))),
    );
  }
  candidate(input: TripRulesRequest, token: string | null) {
    if (!isPlatformBrowser(this.platform)) throw new TripsBriefRequestError('unavailable');
    const request = tripRulesRequest(input);
    return this.http.post(this.url + '/candidate', request, briefHttpOptions(token)).pipe(
      timeout(5500),
      map((r) => {
        if (r.status !== 200 || r.body === null) throw new TripsContractError();
        return decodeTripRulesCandidate(parseTripBriefJson(r.body, 16384), request);
      }),
      catchError((e) => throwError(() => TripsBriefRequestError.from(e))),
    );
  }
}
