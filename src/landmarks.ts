import type { Landmark } from "./core";

// Recognizable Nashville landmarks. Coordinates verified against Wikipedia /
// OSM / official addresses (June 2026). `heading` is a nice spawn facing.
export const LANDMARKS: Landmark[] = [
  { name: "Lower Broadway (honky-tonks)", short: "Broadway", lng: -86.7761, lat: 36.1606, heading: 60 },
  { name: "Ryman Auditorium", short: "Ryman", lng: -86.77847, lat: 36.16125, heading: 85 },
  { name: "Bridgestone Arena", short: "Bridgestone", lng: -86.7785, lat: 36.1593, heading: 0 },
  { name: "AT&T \"Batman\" Building", short: "Batman Bldg", lng: -86.77694, lat: 36.1625, heading: 200 },
  { name: "John Seigenthaler Pedestrian Bridge", short: "Ped Bridge", lng: -86.7722, lat: 36.1609, heading: 75 },
  { name: "Nissan Stadium", short: "Nissan Stadium", lng: -86.77139, lat: 36.16652, heading: 210 },
  { name: "Music City Center", short: "Music City Ctr", lng: -86.7772, lat: 36.1585, heading: 0 },
  { name: "Country Music Hall of Fame", short: "Hall of Fame", lng: -86.7761, lat: 36.15819, heading: 0 },
  { name: "Tennessee State Capitol", short: "Capitol", lng: -86.78441, lat: 36.16589, heading: 180 },
  { name: "Music Row Roundabout (Musica)", short: "Music Row", lng: -86.7923, lat: 36.1518, heading: 45 },
  { name: "Vanderbilt University", short: "Vanderbilt", lng: -86.8045, lat: 36.1465, heading: 0 },
  { name: "The Gulch (Wings mural)", short: "The Gulch", lng: -86.7841, lat: 36.152, heading: 30 },
  { name: "Centennial Park & The Parthenon", short: "Parthenon", lng: -86.81322, lat: 36.14965, heading: 90 },
  { name: "12 South (\"I Believe in Nashville\")", short: "12 South", lng: -86.7899, lat: 36.1235, heading: 0 },
];
