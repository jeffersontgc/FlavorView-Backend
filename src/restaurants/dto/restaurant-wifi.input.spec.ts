import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { WifiSecurity } from '../../utils/enums/restaurants.js';
import { UpdateMyRestaurantInput } from './update-my-restaurant.input.js';
import { UpdateRestaurantInput } from './update-restaurant.input.js';

const validationOptions = { whitelist: true, forbidNonWhitelisted: true } as const;

// The property paths that failed, nested ones included (`wifi.password`)
const failedPaths = async (wifi: unknown): Promise<string[]> => {
  const errors = await validate(plainToInstance(UpdateMyRestaurantInput, { wifi }), validationOptions);
  return errors.flatMap((error) => (error.children ?? []).map((child) => `${error.property}.${child.property}`));
};

const wifiOf = (security: WifiSecurity, password: string | null, ssid: string | null = 'Clientes La Terraza') => ({
  ssid,
  password,
  security,
  hidden: false,
});

describe('UpdateMyRestaurantInput.wifi validation', () => {
  it('accepts a WPA password of 8 to 63 characters, special characters included', async () => {
    await expect(failedPaths(wifiOf(WifiSecurity.WPA, '12345678'))).resolves.toEqual([]);
    await expect(failedPaths(wifiOf(WifiSecurity.WPA, 'a'.repeat(63)))).resolves.toEqual([]);
    await expect(failedPaths(wifiOf(WifiSecurity.WPA, 'p;a:s,s"w\\o rd'))).resolves.toEqual([]);
  });

  it.each([['1234567'], ['a'.repeat(64)], [''], [null]])('rejects the WPA password %j', async (password) => {
    await expect(failedPaths(wifiOf(WifiSecurity.WPA, password))).resolves.toEqual(['wifi.password']);
  });

  it.each([['abcde'], ['abcdefghijklm'], ['0123456789'], ['0123456789abcdefABCDEF0123']])(
    'accepts the WEP key %j (5/13 characters or 10/26 hex digits)',
    async (password) => {
      await expect(failedPaths(wifiOf(WifiSecurity.WEP, password))).resolves.toEqual([]);
    },
  );

  it.each([['abcd'], ['abcdef'], ['012345678g'], ['0123456789abcdefABCDEF012z'], ['12345678901'], [null]])(
    'rejects the WEP key %j',
    async (password) => {
      await expect(failedPaths(wifiOf(WifiSecurity.WEP, password))).resolves.toEqual(['wifi.password']);
    },
  );

  it('accepts an open network only without a password', async () => {
    await expect(failedPaths(wifiOf(WifiSecurity.NONE, null))).resolves.toEqual([]);
    await expect(failedPaths(wifiOf(WifiSecurity.NONE, ''))).resolves.toEqual([]);
    await expect(failedPaths(wifiOf(WifiSecurity.NONE, 'secret12'))).resolves.toEqual(['wifi.password']);
  });

  it('accepts a network name of 1 to 32 characters', async () => {
    await expect(failedPaths(wifiOf(WifiSecurity.NONE, null, 'A'))).resolves.toEqual([]);
    await expect(failedPaths(wifiOf(WifiSecurity.NONE, null, 'S'.repeat(32)))).resolves.toEqual([]);
    await expect(failedPaths(wifiOf(WifiSecurity.NONE, null, ''))).resolves.toEqual(['wifi.ssid']);
    await expect(failedPaths(wifiOf(WifiSecurity.NONE, null, 'S'.repeat(33)))).resolves.toEqual(['wifi.ssid']);
  });

  it('lets a null network name remove the Wi-Fi whatever else is sent', async () => {
    await expect(failedPaths(wifiOf(WifiSecurity.WPA, 'short', null))).resolves.toEqual([]);
    await expect(failedPaths(null)).resolves.toEqual([]);
  });

  it('rejects an unknown security and a non boolean hidden flag', async () => {
    await expect(failedPaths({ ...wifiOf(WifiSecurity.WPA, '12345678'), security: 'WPA3' })).resolves.toContain('wifi.security');
    await expect(failedPaths({ ...wifiOf(WifiSecurity.WPA, '12345678'), hidden: 'yes' })).resolves.toEqual(['wifi.hidden']);
  });

  it('is not part of the root input (unknown fields are rejected)', async () => {
    const errors = await validate(
      plainToInstance(UpdateRestaurantInput, { wifi: wifiOf(WifiSecurity.WPA, '12345678') }),
      validationOptions,
    );

    expect(errors.map((error) => error.property)).toEqual(['wifi']);
  });
});
