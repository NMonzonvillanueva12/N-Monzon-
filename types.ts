
export interface LaughState {
  count: number;
  isLaughing: boolean;
  totalCost: number;
}

export interface SessionStatus {
  isActive: boolean;
  error: string | null;
}

export const COST_PER_LAUGH = 0.60;
