import { registerEnumType } from '@nestjs/graphql';

// ISO 4217 codes a restaurant can price in or switch the menu to.
export enum Currency {
  NIO = 'NIO',
  USD = 'USD',
}

registerEnumType(Currency, { name: 'Currency' });

// `restaurants.status`: follows its owner, inactive while the owner is deactivated.
export enum RestaurantStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

registerEnumType(RestaurantStatus, { name: 'RestaurantStatus' });

// Listing filter: "active" = switched on AND owner active; "inactive" = anything else.
export enum RestaurantState {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

registerEnumType(RestaurantState, { name: 'RestaurantState' });

// Security of the guests' Wi-Fi printed on the table card (the `T:` of a `WIFI:` QR).
export enum WifiSecurity {
  WPA = 'WPA',
  WEP = 'WEP',
  NONE = 'NONE',
}

registerEnumType(WifiSecurity, { name: 'WifiSecurity' });
