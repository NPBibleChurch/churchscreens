import type * as React from 'react';
export type IconName = 'dashboard'|'slides'|'playlists'|'schedule'|'screens'|'media'|'settings'|'plus'|'clock'|'search'|'check'|'x'|'chevron-left'|'chevron-right'|'alert'|'info'|'play'|'pause'|'volume'|'volume-off'|'upload'|'edit'|'approve';
export interface LogoProps { /** Mark height in px (default 32). The wordmark scales with it. */ size?: number; /** false = the arch mark alone (app icon, favicon, collapsed sidebar). */ showWordmark?: boolean }
export declare function Logo(props: LogoProps): React.ReactElement;
export interface IconProps { name: IconName; size?: number; strokeWidth?: number; /** Give a label only when the icon stands alone and means something. */ label?: string; className?: string }
export declare function Icon(props: IconProps): React.ReactElement;
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { variant?: 'primary'|'secondary'|'ghost'|'danger'; size?: 'md'|'sm'; icon?: IconName; /** Icon-only square button: pass aria-label. */ iconOnly?: boolean; /** Renders an <a>. */ href?: string }
export declare function Button(props: ButtonProps): React.ReactElement;
export interface BadgeProps { tone?: 'neutral'|'live'|'pending'|'offline'|'brand'|'special'; dot?: boolean; children?: React.ReactNode }
export declare function Badge(props: BadgeProps): React.ReactElement;
export interface BannerProps { tone?: 'info'|'pending'|'live'|'offline'; title?: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode }
export declare function Banner(props: BannerProps): React.ReactElement;
export interface CardProps { title?: React.ReactNode; action?: React.ReactNode; /** No body padding: for lists and tables. */ flush?: boolean; children?: React.ReactNode; style?: React.CSSProperties }
export declare function Card(props: CardProps): React.ReactElement;
export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> { label: string; hint?: string; error?: string; multiline?: boolean; rows?: number }
export declare function TextField(props: TextFieldProps): React.ReactElement;
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> { label: string; hint?: string; options: Array<string | { value: string; label: string }> }
export declare function Select(props: SelectProps): React.ReactElement;
export interface SwitchProps { label: string; description?: string; checked?: boolean; defaultChecked?: boolean; disabled?: boolean; onChange?: (checked: boolean) => void }
export declare function Switch(props: SwitchProps): React.ReactElement;
export interface TabsProps { label?: string; items: Array<{ id: string; label: string; count?: number | string; tone?: 'pending' }>; value?: string; onChange?: (id: string) => void }
export declare function Tabs(props: TabsProps): React.ReactElement;
export interface SegmentedControlProps { label: string; options: Array<string | { value: string; label: string }>; value?: string; defaultValue?: string; onChange?: (value: string) => void }
export declare function SegmentedControl(props: SegmentedControlProps): React.ReactElement;
export interface NavItemProps { label: string; icon?: IconName; href?: string; active?: boolean; /** Candle count: things waiting on this user. */ count?: number | string }
export declare function NavItem(props: NavItemProps): React.ReactElement;
export interface StatCardProps { label: string; value: React.ReactNode; note?: string; tone?: 'pending'|'offline' }
export declare function StatCard(props: StatCardProps): React.ReactElement;
export interface SlideCardProps { title: string; kicker?: string; /** Thumbnail fill when there is no image (a raw-scale colour). */ color?: string; /** Uploaded artwork URL; replaces the drawn thumbnail. */ image?: string; statuses?: Array<'live'|'pending'|'editPending'|'draft'|'archived'>; window?: string; playlists?: string }
export declare function SlideCard(props: SlideCardProps): React.ReactElement;
export interface ScheduleBlockProps { name: string; time?: string; tone?: 'pine'|'candle'|'plum'|'sage'|'special'; style?: React.CSSProperties }
export declare function ScheduleBlock(props: ScheduleBlockProps): React.ReactElement;
export interface AvatarProps { name: string; size?: number }
export declare function Avatar(props: AvatarProps): React.ReactElement;
declare global { interface Window { ChurchScreens: { Logo: typeof Logo; Icon: typeof Icon; Button: typeof Button; Badge: typeof Badge; Banner: typeof Banner; Card: typeof Card; TextField: typeof TextField; Select: typeof Select; Switch: typeof Switch; Tabs: typeof Tabs; SegmentedControl: typeof SegmentedControl; NavItem: typeof NavItem; StatCard: typeof StatCard; SlideCard: typeof SlideCard; ScheduleBlock: typeof ScheduleBlock; Avatar: typeof Avatar; iconNames: IconName[] } } }
