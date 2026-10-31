import { registerEnumType } from '@nestjs/graphql';

// Diner interactions recorded on the public menu.
export enum AnalyticsEventType {
  DISH_VIEW = 'dish_view',
  AR_OPEN = 'ar_open',
  CURRENCY_SWITCH = 'currency_switch',
}

registerEnumType(AnalyticsEventType, { name: 'AnalyticsEventType' });
