import type {
  EquipmentSlot,
  InputCommand,
  PlayerButtons,
  Vec2,
} from "@fps/shared";

const keyToMovement = (keys: ReadonlySet<string>): Vec2 => ({
  x: Number(keys.has("KeyD")) - Number(keys.has("KeyA")),
  y: Number(keys.has("KeyW")) - Number(keys.has("KeyS")),
});

const RADIANS_PER_MOUSE_COUNT = (0.07 * 0.7 * Math.PI) / 180;

export const weaponSlotForKey = (code: string): EquipmentSlot | undefined =>
  code === "Digit1"
    ? "primary"
    : code === "Digit2"
      ? "secondary"
      : code === "Digit3"
        ? "knife"
        : code === "Digit4"
          ? "spike"
          : undefined;

export const isNoclipToggleKey = (code: string): boolean => code === "KeyN";

export const shouldCaptureGameplayMouse = (pointerLockActive: boolean): boolean =>
  pointerLockActive;

export const mouseLookAfterDelta = (
  yaw: number,
  pitch: number,
  movementX: number,
  movementY: number,
): Readonly<{ yaw: number; pitch: number }> => ({
  // At shared yaw zero the right-handed camera faces +Z, so camera-right is
  // world -X and therefore a negative shared yaw.
  yaw: yaw - movementX * RADIANS_PER_MOUSE_COUNT,
  // Browser Y deltas are negative when the mouse moves up. Shared pitch is
  // negative-up so its hitscan direction and the right-handed camera agree.
  pitch: Math.min(
    Math.PI * 0.495,
    Math.max(-Math.PI * 0.495, pitch + movementY * RADIANS_PER_MOUSE_COUNT),
  ),
});

export class InputManager {
  readonly #canvas: HTMLCanvasElement;
  readonly #keys = new Set<string>();
  readonly #mouseButtons = new Set<number>();
  #yaw = 0;
  #pitch = 0;
  #jumpQueued = false;
  #buyQueued: string | undefined;
  #equipQueued: EquipmentSlot | undefined;
  #noclipToggleQueued = false;

  constructor(canvas: HTMLCanvasElement, canRequestPointerLock: () => boolean = () => true) {
    this.#canvas = canvas;
    canvas.addEventListener("click", () => {
      if (!canRequestPointerLock()) return;
      void canvas.requestPointerLock({ unadjustedMovement: true }).catch((error: unknown) => {
        // Unsupported raw-mouse input may be retried without the option, but a
        // SecurityError means the user just exited pointer lock and must click
        // again; retrying immediately creates an unhandled rejection.
        if (error instanceof DOMException && error.name === "NotSupportedError") {
          return canvas.requestPointerLock().catch(() => undefined);
        }
        return undefined;
      });
    });
    window.addEventListener("keydown", (event) => {
      this.#keys.add(event.code);
      if (event.code === "Space" && !event.repeat) this.#jumpQueued = true;
      if (isNoclipToggleKey(event.code) && !event.repeat) this.#noclipToggleQueued = true;
      const equip = weaponSlotForKey(event.code);
      if (!event.repeat && equip) this.#equipQueued = equip;
    });
    window.addEventListener("keyup", (event) => this.#keys.delete(event.code));
    window.addEventListener("mousedown", (event) => {
      // Editor, buy-menu, and scoreboard clicks are UI input. A shot is valid
      // only while the game canvas owns the mouse through pointer lock.
      if (shouldCaptureGameplayMouse(document.pointerLockElement === canvas)) {
        this.#mouseButtons.add(event.button);
      }
    });
    window.addEventListener("mouseup", (event) => this.#mouseButtons.delete(event.button));
    window.addEventListener("contextmenu", (event) => event.preventDefault());
    window.addEventListener("blur", () => {
      this.#keys.clear();
      this.#mouseButtons.clear();
      this.#noclipToggleQueued = false;
    });
    document.addEventListener("mousemove", (event) => {
      if (document.pointerLockElement !== canvas) return;
      const look = mouseLookAfterDelta(
        this.#yaw,
        this.#pitch,
        event.movementX,
        event.movementY,
      );
      this.#yaw = look.yaw;
      this.#pitch = look.pitch;
    });
  }

  queueBuy(weaponId: string): void {
    this.#buyQueued = weaponId;
  }

  setLook(yaw: number, pitch = 0): void {
    this.#yaw = yaw;
    this.#pitch = Math.min(Math.PI * 0.495, Math.max(-Math.PI * 0.495, pitch));
  }

  command(playerId: string, tick: number): InputCommand {
    const buttons: PlayerButtons = {
      fire: this.#mouseButtons.has(0),
      jump: this.#jumpQueued,
      crouch: this.#keys.has("ControlLeft") || this.#keys.has("ControlRight"),
      walk: this.#keys.has("ShiftLeft") || this.#keys.has("ShiftRight"),
      use: this.#keys.has("KeyE"),
    };
    this.#jumpQueued = false;
    const buy = this.#buyQueued;
    const equip = this.#equipQueued;
    const noclipToggle = this.#noclipToggleQueued;
    this.#buyQueued = undefined;
    this.#equipQueued = undefined;
    this.#noclipToggleQueued = false;
    const verticalMove =
      Number(this.#keys.has("Space")) -
      Number(this.#keys.has("ControlLeft") || this.#keys.has("ControlRight"));
    return {
      playerId,
      tick,
      move: keyToMovement(this.#keys),
      yaw: this.#yaw,
      pitch: this.#pitch,
      buttons,
      ...(verticalMove !== 0 ? { verticalMove } : {}),
      ...(noclipToggle ? { noclipToggle: true } : {}),
      ...(buy ? { buy: { weaponId: buy } } : {}),
      ...(equip ? { equip } : {}),
    };
  }
}
