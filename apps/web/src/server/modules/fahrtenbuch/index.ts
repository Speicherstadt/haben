/*
 * Fahrtenbuch (#1092): Fahrzeuge, Fahrten und Kilometerstände, Auswertung und Export. Bucht nichts.
 *
 * Öffentliche Schnittstelle des Moduls: Andere Module, Server Functions und Routen importieren nur von hier
 * (Modulgrenzen, scripts/modulgrenzen/regel.ts).
 */
export { type TripInput, tripInputSchema, type VehicleInput, vehicleInputSchema } from "./trip-schema.ts";
export { archiveVehicle, createVehicle, listVehicles, updateVehicle, type VehicleListEntry, vehicleReferences } from "./vehicles.ts";
export { createTrip, reverseTrip, tripLog } from "./trips.ts";
export { tripLogFile, type TripLogFile, tripLogsOfYear } from "./export.ts";
