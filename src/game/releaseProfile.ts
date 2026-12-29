declare const __PALMSTRIKE_REHEARSAL__: boolean;
export const ASSET_REHEARSAL = typeof __PALMSTRIKE_REHEARSAL__ !== 'undefined' && __PALMSTRIKE_REHEARSAL__;

declare const __PALMSTRIKE_STATIC_BETA__: boolean;
declare const __PALMSTRIKE_ANONYMOUS_BETA__: boolean;
export const ANONYMOUS_BETA = typeof __PALMSTRIKE_ANONYMOUS_BETA__ !== 'undefined' && __PALMSTRIKE_ANONYMOUS_BETA__;
export const STATIC_BETA = typeof __PALMSTRIKE_STATIC_BETA__ !== 'undefined' && __PALMSTRIKE_STATIC_BETA__;
