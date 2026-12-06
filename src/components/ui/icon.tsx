import {
  Baby, BookOpen, Briefcase, Bus, Car, CircleEllipsis, CircleHelp, Coffee, Coins, Dumbbell, Flag, Gift, GraduationCap,
  HeartPulse, House, Landmark, Laptop, Leaf, Mountain, Music, Palette, PartyPopper, PawPrint, PiggyBank, Plane, Receipt,
  Repeat, Rocket, Shield, Shirt, ShoppingCart, Smartphone, Sparkles, Target, Utensils, Wrench, Building2, Car as CarIcon,
  type LucideIcon,
} from "lucide-react";

/** Curated icon set for categories and goals (keeps the bundle small and the look consistent). */
export const ICONS: Record<string, LucideIcon> = {
  utensils: Utensils,
  "shopping-cart": ShoppingCart,
  shirt: Shirt,
  bus: Bus,
  car: Car,
  "party-popper": PartyPopper,
  plane: Plane,
  "heart-pulse": HeartPulse,
  "graduation-cap": GraduationCap,
  sparkles: Sparkles,
  repeat: Repeat,
  gift: Gift,
  home: House,
  receipt: Receipt,
  "paw-print": PawPrint,
  landmark: Landmark,
  "circle-ellipsis": CircleEllipsis,
  briefcase: Briefcase,
  laptop: Laptop,
  coins: Coins,
  coffee: Coffee,
  baby: Baby,
  dumbbell: Dumbbell,
  "book-open": BookOpen,
  smartphone: Smartphone,
  wrench: Wrench,
  music: Music,
  palette: Palette,
  shield: Shield,
  target: Target,
  "piggy-bank": PiggyBank,
  mountain: Mountain,
  rocket: Rocket,
  building: Building2,
  flag: Flag,
  leaf: Leaf,
  vehicle: CarIcon,
};

export function Icon({ name, className, strokeWidth = 1.9 }: { name: string | null | undefined; className?: string; strokeWidth?: number }) {
  const C = (name && ICONS[name]) || CircleHelp;
  return <C className={className} strokeWidth={strokeWidth} aria-hidden />;
}

export function CategoryBadge({ icon, color, size = "md" }: { icon: string; color: string; size?: "sm" | "md" | "lg" }) {
  const dims = size === "sm" ? "size-8 rounded-xl" : size === "lg" ? "size-12 rounded-2xl" : "size-10 rounded-[14px]";
  const iconSize = size === "sm" ? "size-4" : size === "lg" ? "size-6" : "size-5";
  return (
    <span className={`${dims} inline-flex shrink-0 items-center justify-center`} style={{ backgroundColor: `${color}26`, color: shade(color) }}>
      <Icon name={icon} className={iconSize} />
    </span>
  );
}

/** Darken a hex color for legible foreground use on its own tint. */
export function shade(hex: string, amount = 0.35): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - amount));
  const g = Math.round(((n >> 8) & 255) * (1 - amount));
  const b = Math.round((n & 255) * (1 - amount));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}
