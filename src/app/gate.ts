/**
 * The guests' pages behind their customer surface's gate, with the engine's own module
 * (`@adminiumjs/public-client/gate`, Adminium 0.3.91; no copy of another app's): one gate per page, set from the
 * served config's surface (closed while the owner has it switched off) and moved by every refusal the public client
 * hears for the surface's own reason (`onSurfaceRefused: GATE.refused`).
 *
 * The café's pages have no sign-in of their own (a guest finds a booking by its code and mobile, never an account),
 * so a surface for signed-in or invited visitors draws the same gated page as a closed one, with its own words. The
 * legal pages stay open behind every gate.
 */
import { createGate, gateOfSurface, type Gate, type ServedSurface } from "@adminiumjs/public-client/gate";
import { useSyncExternalStore } from "react";

export const GATE = createGate();

/** Put the page behind the gate its served surface asks for (none for an open one, or a config that names none). */
export const gateFromSurface = (surface: ServedSurface | null | undefined): void => GATE.set(gateOfSurface(surface ?? null));

export const useGate = (): Gate | null => useSyncExternalStore(GATE.subscribe, GATE.now, () => null);
