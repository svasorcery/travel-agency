import { mergeApplicationConfig } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { hotelRateExample } from '../test-fixtures/trip-hotel-rate-example';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { installTravelFramePolicy } from './app/auth/travel-frame-policy';
import { TRIP_RATE_EXAMPLE } from './app/trips/trip-hotel-rates';

installTravelFramePolicy(document, window.location, window.__TRAVEL_FLIGHTS_AUTH__ ?? null);
const config = mergeApplicationConfig(appConfig, {
  providers: [{ provide: TRIP_RATE_EXAMPLE, useValue: hotelRateExample }],
});
bootstrapApplication(App, config).catch((err) => console.error(err));
