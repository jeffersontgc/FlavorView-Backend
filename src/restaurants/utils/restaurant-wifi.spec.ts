import { v4 as uuidv4 } from 'uuid';
import type { AuthUser } from '../../types/auth.js';
import { WifiSecurity } from '../../utils/enums/restaurants.js';
import { Role } from '../../utils/roles.js';
import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import { Restaurant } from '../restaurants.entity.js';
import { toOwnerWifi, toWifiColumns } from './restaurant-wifi.js';

const restaurantUuid = uuidv4();

// The Wi-Fi lives in the restaurant's config.
const restaurant = Object.assign(new Restaurant(), {
  uuid: restaurantUuid,
  config: Object.assign(new RestaurantConfig(), {
    wifiSsid: 'Clientes La Terraza',
    wifiPassword: 'p;a:s,s"w\\ord',
    wifiSecurity: WifiSecurity.WPA,
    wifiHidden: true,
  }),
});

const userOf = (role: Role, ownRestaurantUuid: string | null): AuthUser => ({
  id: 1,
  uuid: uuidv4(),
  email: 'ana@example.com',
  role,
  restaurantId: ownRestaurantUuid ? 1 : null,
  restaurantUuid: ownRestaurantUuid,
  sessionId: 1,
  sessionUuid: uuidv4(),
});

const NO_WIFI = {
  wifiSsid: null,
  wifiPassword: null,
  wifiSecurity: WifiSecurity.WPA,
  wifiHidden: false,
};

describe('toWifiColumns', () => {
  it('stores a WPA network as sent', () => {
    expect(
      toWifiColumns({
        ssid: 'Clientes',
        password: '12345678',
        security: WifiSecurity.WPA,
        hidden: true,
      }),
    ).toEqual({
      wifiSsid: 'Clientes',
      wifiPassword: '12345678',
      wifiSecurity: WifiSecurity.WPA,
      wifiHidden: true,
    });
  });

  it('never stores a password for an open network', () => {
    expect(
      toWifiColumns({
        ssid: 'Clientes',
        password: '',
        security: WifiSecurity.NONE,
        hidden: false,
      }).wifiPassword,
    ).toBeNull();
  });

  it('clears everything when the network name is cleared, or the whole Wi-Fi is null', () => {
    expect(
      toWifiColumns({
        ssid: null,
        password: '12345678',
        security: WifiSecurity.WEP,
        hidden: true,
      }),
    ).toEqual(NO_WIFI);
    expect(toWifiColumns(null)).toEqual(NO_WIFI);
  });
});

describe('toOwnerWifi (who can read the Wi-Fi)', () => {
  it('gives the restaurant its own owner', () => {
    expect(toOwnerWifi(restaurant, userOf(Role.OWNER, restaurantUuid))).toEqual(
      {
        ssid: 'Clientes La Terraza',
        password: 'p;a:s,s"w\\ord',
        security: WifiSecurity.WPA,
        hidden: true,
      },
    );
  });

  it('hides it from root (console), from another owner and from anonymous callers', () => {
    expect(toOwnerWifi(restaurant, userOf(Role.ROOT, null))).toBeNull();
    expect(toOwnerWifi(restaurant, userOf(Role.OWNER, uuidv4()))).toBeNull();
    expect(toOwnerWifi(restaurant, undefined)).toBeNull();
  });

  it('is null while the owner has not set it', () => {
    const withoutWifi = Object.assign(new Restaurant(), {
      uuid: restaurantUuid,
      config: Object.assign(new RestaurantConfig(), NO_WIFI),
    });

    expect(
      toOwnerWifi(withoutWifi, userOf(Role.OWNER, restaurantUuid)),
    ).toBeNull();
  });
});
