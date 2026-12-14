// DriveFive icon set. One place that decides how every icon looks, instead of
// importing a default library glyph-by-glyph. Phosphor "duotone" gives the
// brand a filled, two-tone mark (emerald tint on the fill layer) that reads as
// ours rather than the thin-stroke default; utility chrome (close, menu, sign
// out) stays "bold" so it reads as a control, not decoration. Domain glyphs are
// chosen for what they mean in a rental: steering wheel = with driver, ID card
// = KTP/SIM, gas pump = fuel level, CSV file = report export, WhatsApp = admin.
import {
  ArrowRight as PhArrowRight,
  ArrowUpRight as PhArrowUpRight,
  ArrowsClockwise,
  Bell as PhBell,
  CalendarBlank,
  CalendarDots,
  CalendarCheck as PhCalendarCheck,
  CarProfile,
  Check as PhCheck,
  CheckCircle,
  ClipboardText,
  Clock as PhClock,
  Copy as PhCopy,
  CreditCard as PhCreditCard,
  DownloadSimple,
  FileCsv,
  FileText as PhFileText,
  GasPump,
  Gauge as PhGauge,
  GearSix,
  IdentificationCard,
  Key,
  List,
  Lock as PhLock,
  Plus as PhPlus,
  Printer as PhPrinter,
  Quotes,
  Scales,
  ShieldCheck as PhShieldCheck,
  ShieldWarning,
  SignOut,
  Star as PhStar,
  SteeringWheel,
  UserCheck as PhUserCheck,
  Users as PhUsers,
  Warning,
  WhatsappLogo,
  Wrench as PhWrench,
  X as PhX
} from '@phosphor-icons/react';

// Accepts the props the app already passes (size, strokeWidth, fill, className,
// aria-*). strokeWidth is dropped; fill="currentColor" means "solid" (ratings).
function make(Glyph, defaultWeight = 'duotone') {
  function Icon({ size = 18, strokeWidth, fill, weight, ...rest }) {
    const w = weight || (fill === 'currentColor' ? 'fill' : defaultWeight);
    return <Glyph size={size} weight={w} aria-hidden={rest['aria-label'] ? undefined : true} {...rest} />;
  }
  Icon.displayName = `D5Icon(${Glyph.displayName || 'glyph'})`;
  return Icon;
}

export const AlertTriangle = make(Warning);
export const ArrowRight = make(PhArrowRight, 'bold');
export const ArrowUpRight = make(PhArrowUpRight, 'bold');
export const Bell = make(PhBell);
export const Calendar = make(CalendarBlank);
export const CalendarCheck = make(PhCalendarCheck);
export const Car = make(CarProfile);
export const Check = make(PhCheck, 'bold');
export const CheckCircle2 = make(CheckCircle);
export const Clipboard = make(ClipboardText);
export const ClipboardCopy = make(ClipboardText);
export const CalendarClock = make(CalendarDots);
export const Clock = make(PhClock);
export const Copy = make(PhCopy);
export const CreditCard = make(PhCreditCard);
export const Download = make(DownloadSimple, 'bold');
export const FileSpreadsheet = make(FileCsv);
export const FileText = make(PhFileText);
export const Fuel = make(GasPump);
export const Gauge = make(PhGauge);
export const IdCard = make(IdentificationCard);
export const KeyRound = make(Key);
export const Lock = make(PhLock);
export const LogOut = make(SignOut, 'bold');
export const Menu = make(List, 'bold');
export const MessageCircle = make(WhatsappLogo);
export const Plus = make(PhPlus, 'bold');
export const Printer = make(PhPrinter);
export const Quote = make(Quotes);
export const RefreshCw = make(ArrowsClockwise, 'bold');
export const Scale = make(Scales);
export const Settings = make(GearSix);
export const ShieldAlert = make(ShieldWarning);
export const ShieldCheck = make(PhShieldCheck);
export const Star = make(PhStar);
export const Steering = make(SteeringWheel);
export const UserCheck = make(PhUserCheck);
export const Users = make(PhUsers);
export const Wrench = make(PhWrench);
export const X = make(PhX, 'bold');
