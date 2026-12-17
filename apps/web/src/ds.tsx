import * as React from 'react';
import type * as DS from './ds/index';

export type { IconName } from './ds/index';

// bundle.js defines window.ChurchScreens and resolves window.React lazily, so these wrappers look the
// component up at render time and never at import time.
function wrap<K extends keyof Window['ChurchScreens']>(name: K): Window['ChurchScreens'][K] {
  const C: any = (props: any) => React.createElement((window.ChurchScreens as any)[name], props);
  C.displayName = `DS.${String(name)}`;
  return C;
}

export const Logo = wrap('Logo');
export const Icon = wrap('Icon');
export const Button = wrap('Button');
export const Badge = wrap('Badge');
export const Banner = wrap('Banner');
export const Card = wrap('Card');
export const TextField = wrap('TextField');
export const Select = wrap('Select');
export const Switch = wrap('Switch');
export const Tabs = wrap('Tabs');
export const SegmentedControl = wrap('SegmentedControl');
export const NavItem = wrap('NavItem');
export const StatCard = wrap('StatCard');
export const SlideCard = wrap('SlideCard');
export const ScheduleBlock = wrap('ScheduleBlock');
export const Avatar = wrap('Avatar');
export type { DS };
