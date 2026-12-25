import { INDIAN_STATES } from "@/lib/constants";

export function normalizeStateName(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = INDIAN_STATES.find((s) => s.name.toLowerCase() === trimmed.toLowerCase());
  return match ? match.name : trimmed;
}

export function stateCodeForName(name: string | null | undefined): string | null {
  if (!name) return null;
  const match = INDIAN_STATES.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  return match?.code ?? null;
}

export function stateNameForCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const match = INDIAN_STATES.find((s) => s.code === code.trim().padStart(2, "0"));
  return match?.name ?? null;
}

/**
 * Resolves the state/state-code pair from a partial update while preserving
 * existing values that were not supplied.
 */
export function resolveStateUpdate(
  input: { state?: string | null; stateCode?: string | null },
  existing: { state: string | null; stateCode: string | null },
): { state: string | null; stateCode: string | null } | null {
  const stateTouched = input.state !== undefined;
  const codeTouched = input.stateCode !== undefined;
  if (!stateTouched && !codeTouched) return null;

  let state = stateTouched ? normalizeStateName(input.state) : existing.state;
  let stateCode = codeTouched ? input.stateCode ?? null : existing.stateCode;

  if (codeTouched && input.stateCode) {
    const fromCode = stateNameForCode(input.stateCode);
    if (fromCode) state = fromCode;
  }
  if (stateTouched && input.state && !codeTouched) {
    const fromName = stateCodeForName(input.state);
    if (fromName) stateCode = fromName;
  }
  if (stateTouched && input.state === null && !codeTouched) {
    stateCode = null;
  }
  if (codeTouched && input.stateCode === null && !stateTouched) {
    state = null;
  }
  return { state, stateCode };
}
