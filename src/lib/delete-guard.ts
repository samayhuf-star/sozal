/**
 * Click-through guard for the final step of a two-step destructive confirm.
 *
 * The final button is swapped in under the pointer/focus of the "Yes, continue"
 * button, so the same physical click or held key can otherwise activate it.
 * An activation only counts if its pointerdown/keydown happened after the
 * final step was armed AND the arming delay has elapsed.
 */
export const DELETE_ARM_DELAY_MS = 600;

export class DeleteGuard {
  private armedAt: number | null = null;
  private pressed: "pointer" | "key" | null = null;
  private fired = false;

  constructor(private readonly delayMs: number = DELETE_ARM_DELAY_MS) {}

  /** Call when the final step is shown. */
  arm(now: number): void {
    this.armedAt = now + this.delayMs;
    this.pressed = null;
    this.fired = false;
  }

  reset(): void {
    this.armedAt = null;
    this.pressed = null;
    this.fired = false;
  }

  isReady(now: number): boolean {
    return this.armedAt !== null && now >= this.armedAt;
  }

  pointerDown(now: number): void {
    this.pressed = this.isReady(now) ? "pointer" : null;
  }

  keyDown(now: number, key: string, repeat: boolean): void {
    if (repeat || (key !== "Enter" && key !== " ")) return;
    this.pressed = this.isReady(now) ? "key" : null;
  }

  /**
   * Decide whether a click event may confirm. `detail` is the DOM click count:
   * 0 for keyboard/programmatic activation, >=1 for pointer clicks.
   * Each press can confirm at most once, and only one confirm is allowed.
   */
  click(now: number, detail: number): boolean {
    const press = this.pressed;
    this.pressed = null;
    if (this.fired || !this.isReady(now) || press === null) return false;
    if (detail === 0 ? press !== "key" : press !== "pointer") return false;
    this.fired = true;
    return true;
  }

  /** Allow another attempt (e.g. after a failed delete). */
  release(): void {
    this.fired = false;
    this.pressed = null;
  }
}
