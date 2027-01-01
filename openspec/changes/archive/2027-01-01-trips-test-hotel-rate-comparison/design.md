## Context

The RT5/H4 weekend is historical. HotelSearchService accepts future dates in curated areas that do not include Petersburg. The current two adapters expose supplier costs. The independent plan review confirmed these limits and assigned actual search and provider integration to a separate future stage.

## Goals / Non-Goals

Exercise the local decision with two rates for one room and a supplier-price-only control. Reuse the Hotels decoders, existing budget and evening checks. Do not call quote, purchase, reservation links or any provider. Do not add a hotel catalogue, simulate live availability, change dates or alter the application clock.

## Decisions

Use an explicit inspection-only web build with a fictional source, no such provider in ordinary builds. Keep the example lifetime bounded in the browser. Check the original search identity, source, property, room, rate, party, stay and expiry. Tie the prepared entrance and separate local time assumptions to the example, never to hotel names. Keep the historical dates and warnings visible.

The traveler amount is for the whole party and stay. Only add known separate whole-stay obligations once. Keep meal costs unchanged and display scoped breakfast and cancellation facts separately. Recheck the new check-in, preparation and transfer intervals. Do not infer morning, checkout, storage or a positive schedule from unknown facts.

## Risks / Trade-offs

The test source proves decoding and comparison only. An expired or mismatched rate cannot influence the current estimate. No rate data or plan details are retained across sessions. A future real Hotels flow requires compatible dates and destination, traveler-facing prices and reviewed location evidence.
