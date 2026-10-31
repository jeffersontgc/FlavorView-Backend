import { registerEnumType } from '@nestjs/graphql';

// ISO 4217 codes a restaurant can price in or switch the menu to.
export enum Currency {
  NIO = 'NIO',
  USD = 'USD',
}

registerEnumType(Currency, { name: 'Currency' });
