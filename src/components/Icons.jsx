// DriveFive icon set: Lucide line icons, the common, recognisable style used across
// modern web apps. One consistent stroke (2px at 24px), no tinted duotone fills, so
// every icon reads as a plain symbol of what it means. All icons go through this
// file, so the rest of the app imports names from here, never from the library.
import {
  AlertTriangle as LAlertTriangle,
  ArrowRight as LArrowRight,
  ArrowUpRight as LArrowUpRight,
  BadgeCheck as LBadgeCheck,
  Bell as LBell,
  Calendar as LCalendar,
  CalendarCheck as LCalendarCheck,
  CalendarClock as LCalendarClock,
  CarFront,
  Check as LCheck,
  CircleCheck,
  ClipboardCopy as LClipboardCopy,
  ClipboardList,
  Clock as LClock,
  Copy as LCopy,
  CreditCard as LCreditCard,
  Download as LDownload,
  FileSpreadsheet as LFileSpreadsheet,
  FileText as LFileText,
  Fuel as LFuel,
  Gauge as LGauge,
  IdCard as LIdCard,
  KeyRound as LKeyRound,
  Lock as LLock,
  LogOut as LLogOut,
  MapPin as LMapPin,
  Menu as LMenu,
  MessageCircle as LMessageCircle,
  Plus as LPlus,
  Printer as LPrinter,
  Quote as LQuote,
  RefreshCw as LRefreshCw,
  Scale as LScale,
  Settings as LSettings,
  ShieldAlert as LShieldAlert,
  ShieldCheck as LShieldCheck,
  Sparkles as LSparkles,
  Star as LStar,
  Truck as LTruck,
  UserCheck as LUserCheck,
  UserRound,
  Users as LUsers,
  Wallet as LWallet,
  Wrench as LWrench,
  X as LX
} from 'lucide-react';

// Keeps the props the app already passes (size, strokeWidth, fill, color, className,
// aria-*). Decorative by default; pass aria-label to make an icon meaningful.
function make(Glyph) {
  function Icon({ size = 18, strokeWidth = 2, ...rest }) {
    return <Glyph size={size} strokeWidth={strokeWidth} aria-hidden={rest['aria-label'] ? undefined : true} {...rest} />;
  }
  Icon.displayName = `DriveFiveIcon(${Glyph.displayName || 'glyph'})`;
  return Icon;
}

export const AlertTriangle = make(LAlertTriangle);
export const ArrowRight = make(LArrowRight);
export const ArrowUpRight = make(LArrowUpRight);
export const BadgeCheck = make(LBadgeCheck);
export const Bell = make(LBell);
export const Calendar = make(LCalendar);
export const CalendarCheck = make(LCalendarCheck);
export const CalendarClock = make(LCalendarClock);
export const Car = make(CarFront);
export const Check = make(LCheck);
export const CheckCircle2 = make(CircleCheck);
export const Clipboard = make(ClipboardList);
export const ClipboardCopy = make(LClipboardCopy);
export const Clock = make(LClock);
export const Copy = make(LCopy);
export const CreditCard = make(LCreditCard);
export const Download = make(LDownload);
export const FileSpreadsheet = make(LFileSpreadsheet);
export const FileText = make(LFileText);
export const Fuel = make(LFuel);
export const Gauge = make(LGauge);
export const IdCard = make(LIdCard);
export const KeyRound = make(LKeyRound);
export const Lock = make(LLock);
export const LogOut = make(LLogOut);
export const MapPin = make(LMapPin);
export const Menu = make(LMenu);
export const MessageCircle = make(LMessageCircle);
export const Plus = make(LPlus);
export const Printer = make(LPrinter);
export const Quote = make(LQuote);
export const RefreshCw = make(LRefreshCw);
export const Scale = make(LScale);
export const Settings = make(LSettings);
export const ShieldAlert = make(LShieldAlert);
export const ShieldCheck = make(LShieldCheck);
export const Sparkles = make(LSparkles);
export const Star = make(LStar);
export const Steering = make(UserRound);
export const Truck = make(LTruck);
export const UserCheck = make(LUserCheck);
export const Users = make(LUsers);
export const Wallet = make(LWallet);
export const Wrench = make(LWrench);
export const X = make(LX);
