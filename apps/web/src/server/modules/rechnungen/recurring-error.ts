import { UserError } from "../../errors.ts";

export class RecurringError extends UserError {}

export class RecurringConflict extends RecurringError {}
