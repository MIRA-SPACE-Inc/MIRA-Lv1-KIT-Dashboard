/**
 * 거리센서 page — no firmware commands.
 *
 * The simplified page only displays measured telemetry (ToF distance,
 * TCS34725 RGB/Clear, computed lux/CCT) and sensor ACK/ERR state, so
 * there is no command API layer here anymore. This file is kept as an
 * empty module so the src/optical file set stays stable.
 */
export {};
