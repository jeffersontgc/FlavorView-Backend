import type { AuthUser } from '../../types/auth.js';
import { COLUMN_LENGTH, WIFI_LIMITS } from '../../utils/constants.js';
import { WifiSecurity } from '../../utils/enums/restaurants.js';
import { Role } from '../../utils/roles.js';
import type { RestaurantWifiInput } from '../dto/restaurant-wifi.input.js';
import type { RestaurantWifi } from '../models/restaurant-wifi.model.js';
import type { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import type { Restaurant } from '../restaurants.entity.js';

type WifiColumns = Pick<
  RestaurantConfig,
  'wifiSsid' | 'wifiPassword' | 'wifiSecurity' | 'wifiHidden'
>;

const HEX_PATTERN = /^[0-9A-Fa-f]+$/;

const NO_WIFI: WifiColumns = {
  wifiSsid: null,
  wifiPassword: null,
  wifiSecurity: WifiSecurity.WPA,
  wifiHidden: false,
};

const isValidWepKey = (password: string): boolean =>
  (WIFI_LIMITS.WEP_TEXT_LENGTHS as readonly number[]).includes(
    password.length,
  ) ||
  ((WIFI_LIMITS.WEP_HEX_LENGTHS as readonly number[]).includes(
    password.length,
  ) &&
    HEX_PATTERN.test(password));

// The password a network of this security accepts (what a phone will try when it scans the QR).
export const isValidWifiPassword = (
  security: WifiSecurity,
  password: string | null | undefined,
): boolean => {
  const value = password ?? '';
  if (security === WifiSecurity.NONE) return value === '';
  if (security === WifiSecurity.WEP) return isValidWepKey(value);
  return (
    value.length >= WIFI_LIMITS.WPA_PASSWORD_MIN &&
    value.length <= COLUMN_LENGTH.WIFI_PASSWORD
  );
};

// Clearing the network name (or the whole Wi-Fi) clears everything else too.
export const toWifiColumns = (
  wifi: RestaurantWifiInput | null,
): WifiColumns => {
  if (!wifi?.ssid) return NO_WIFI;
  const isOpen = wifi.security === WifiSecurity.NONE;
  return {
    wifiSsid: wifi.ssid,
    wifiPassword: isOpen ? null : (wifi.password ?? null),
    wifiSecurity: wifi.security,
    wifiHidden: wifi.hidden,
  };
};

// Only the restaurant's own owner sees its Wi-Fi: root, other owners and anonymous callers get null.
// Reads restaurant.config, which the caller loads.
export const toOwnerWifi = (
  restaurant: Restaurant,
  user: AuthUser | undefined,
): RestaurantWifi | null => {
  const isOwnRestaurant =
    user?.role === Role.OWNER && user.restaurantUuid === restaurant.uuid;
  const { config } = restaurant;
  if (!isOwnRestaurant || !config?.wifiSsid) return null;
  return {
    ssid: config.wifiSsid,
    password: config.wifiPassword,
    security: config.wifiSecurity,
    hidden: config.wifiHidden,
  };
};
