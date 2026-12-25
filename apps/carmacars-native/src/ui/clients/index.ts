import type { ClientComp } from './types';
import { CLIENTS as common } from './common';
import { CLIENTS as todo } from './todo';
import { CLIENTS as money } from './money';
import { CLIENTS as booking } from './booking';
import { CLIENTS as trips } from './trips';
import { CLIENTS as cars } from './cars';
import { CLIENTS as leads } from './leads';
import { CLIENTS as phone } from './phone';

// REQ-842 slice 2 (Admin core): every native counterpart of a website client component the 34 Admin core pages reach,
// by the website's id. The screen renderer looks a client component up here.
export const SLICE2_CLIENTS: Record<string, ClientComp> = { ...common, ...todo, ...money, ...booking, ...trips, ...cars, ...leads, ...phone };
