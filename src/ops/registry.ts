import { adjustments } from "./adjustments";
import { filterGroups, lensBlur } from "./filters";
import type { Op } from "./types";

export { adjustments, filterGroups };

export const opsById = new Map<string, Op>([...adjustments, ...filterGroups.flat(), lensBlur].map((o) => [o.id, o]));
