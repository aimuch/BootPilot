export type BootOrderDraftState =
  | {
      status: "synced";
      syncedOrder: string[];
      draftOrder: string[];
      timeoutInput: string;
      timeoutDirty: boolean;
    }
  | {
      status: "dirty";
      syncedOrder: string[];
      draftOrder: string[];
      timeoutInput: string;
      timeoutDirty: boolean;
    }
  | {
      status: "saving";
      syncedOrder: string[];
      draftOrder: string[];
      timeoutInput: string;
      timeoutDirty: boolean;
    };

export type BootOrderEvent =
  | { type: "BACKEND_SYNCED"; order: string[]; validEntryIds: string[]; timeoutSeconds: number | null }
  | { type: "MOVED"; index: number; delta: -1 | 1 }
  | { type: "PINNED_DEFAULT"; id: string }
  | { type: "ADDED_TO_ORDER"; id: string }
  | { type: "DISCARDED" }
  | { type: "SAVE_STARTED" }
  | { type: "SAVE_ABORTED" }
  | { type: "TIMEOUT_CHANGED"; value: string }
  | { type: "TIMEOUT_APPLIED" };

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function classifyOrderStatus(syncedOrder: string[], draftOrder: string[]): "synced" | "dirty" {
  return arraysEqual(syncedOrder, draftOrder) ? "synced" : "dirty";
}

export function createInitialBootOrderState(
  order: string[],
  timeoutSeconds: number | null
): BootOrderDraftState {
  return {
    status: "synced",
    syncedOrder: [...order],
    draftOrder: [...order],
    timeoutInput: timeoutSeconds !== null ? String(timeoutSeconds) : "1",
    timeoutDirty: false,
  };
}

export function bootOrderReducer(
  state: BootOrderDraftState,
  event: BootOrderEvent
): BootOrderDraftState {
  switch (event.type) {
    case "BACKEND_SYNCED": {
      const nextTimeoutInput = state.timeoutDirty
        ? state.timeoutInput
        : event.timeoutSeconds !== null
          ? String(event.timeoutSeconds)
          : state.timeoutInput;

      // Preserve user's unsaved BootOrder draft across background refreshes,
      // only pruning IDs that were deleted from the motherboard.
      if (state.status === "dirty") {
        const validSet = new Set(event.validEntryIds);
        const prunedDraft = state.draftOrder.filter((id) => validSet.has(id));
        const status = classifyOrderStatus(event.order, prunedDraft);
        return {
          status,
          syncedOrder: [...event.order],
          draftOrder: prunedDraft,
          timeoutInput: nextTimeoutInput,
          timeoutDirty: state.timeoutDirty,
        };
      }

      return {
        status: "synced",
        syncedOrder: [...event.order],
        draftOrder: [...event.order],
        timeoutInput: nextTimeoutInput,
        timeoutDirty: state.timeoutDirty,
      };
    }

    case "MOVED": {
      if (state.status === "saving") return state;
      const nextIdx = event.index + event.delta;
      if (nextIdx < 0 || nextIdx >= state.draftOrder.length) return state;
      const nextDraft = [...state.draftOrder];
      const [item] = nextDraft.splice(event.index, 1);
      nextDraft.splice(nextIdx, 0, item);
      return {
        ...state,
        status: classifyOrderStatus(state.syncedOrder, nextDraft),
        draftOrder: nextDraft,
      };
    }

    case "PINNED_DEFAULT": {
      if (state.status === "saving") return state;
      const nextDraft = [event.id, ...state.draftOrder.filter((x) => x !== event.id)];
      return {
        ...state,
        status: classifyOrderStatus(state.syncedOrder, nextDraft),
        draftOrder: nextDraft,
      };
    }

    case "ADDED_TO_ORDER": {
      if (state.status === "saving") return state;
      if (state.draftOrder.includes(event.id)) return state;
      const nextDraft = [...state.draftOrder, event.id];
      return {
        ...state,
        status: classifyOrderStatus(state.syncedOrder, nextDraft),
        draftOrder: nextDraft,
      };
    }

    case "DISCARDED": {
      if (state.status === "saving") return state;
      return {
        ...state,
        status: "synced",
        draftOrder: [...state.syncedOrder],
      };
    }

    case "SAVE_STARTED": {
      if (state.status !== "dirty") return state;
      return {
        ...state,
        status: "saving",
      };
    }

    case "SAVE_ABORTED": {
      if (state.status !== "saving") return state;
      return {
        ...state,
        status: classifyOrderStatus(state.syncedOrder, state.draftOrder),
      };
    }

    case "TIMEOUT_CHANGED": {
      return {
        ...state,
        timeoutInput: event.value,
        timeoutDirty: true,
      };
    }

    case "TIMEOUT_APPLIED": {
      return {
        ...state,
        timeoutDirty: false,
      };
    }
  }
}
