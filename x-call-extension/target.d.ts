export type XCallTarget={kind:'profile'|'dm';url:string;label:string};
export function xCallTarget(raw:unknown):XCallTarget|null;
export function parseXCallCommand(raw:unknown):{target:string}|null;
