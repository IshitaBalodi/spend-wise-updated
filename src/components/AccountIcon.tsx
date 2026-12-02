import {
  Banknote,
  CreditCard,
  Landmark,
  PiggyBank,
  Smartphone,
  Wallet,
} from 'lucide-react';
import type { AccountIconId } from '../schemas/phase1';

interface AccountIconProps {
  icon: AccountIconId;
  color: string;
  size?: 'sm' | 'md' | 'lg';
}

export function AccountIcon({ icon, color, size = 'md' }: AccountIconProps) {
  const boxClass =
    size === 'sm'
      ? 'w-9 h-9 rounded-xl'
      : size === 'lg'
        ? 'w-12 h-12 rounded-2xl'
        : 'w-11 h-11 rounded-[16px]';

  const iconClass = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';

  const renderGlyph = () => {
    switch (icon) {
      case 'landmark':
        return <Landmark className={iconClass} />;
      case 'banknote':
        return <Banknote className={iconClass} />;
      case 'credit-card':
        return <CreditCard className={iconClass} />;
      case 'piggy-bank':
        return <PiggyBank className={iconClass} />;
      case 'smartphone':
        return <Smartphone className={iconClass} />;
      case 'wallet':
      default:
        return <Wallet className={iconClass} />;
    }
  };

  return (
    <div
      className={`${boxClass} flex items-center justify-center shrink-0 text-white shadow-sm`}
      style={{
        backgroundColor: color,
        boxShadow: `0 8px 18px -6px ${color}80`,
      }}
    >
      {renderGlyph()}
    </div>
  );
}
