import { Field, InputType } from '@nestjs/graphql';
import { IsBoolean, IsEnum, IsOptional, IsString, Length, ValidateBy, ValidateIf, type ValidationOptions } from 'class-validator';
import { COLUMN_LENGTH, WIFI_LIMITS, WIFI_MESSAGES } from '../../utils/constants.js';
import { WifiSecurity } from '../../utils/enums/restaurants.js';
import { isValidWifiPassword } from '../utils/restaurant-wifi.js';

const IS_WIFI_PASSWORD = 'isWifiPassword';

// The password is checked against the security sent with it (WPA, WEP or none).
const IsWifiPasswordForSecurity = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: IS_WIFI_PASSWORD,
      validator: {
        validate: (value: unknown, args) => {
          const security = (args?.object as Partial<RestaurantWifiInput> | undefined)?.security ?? WifiSecurity.WPA;
          return (value === null || value === undefined || typeof value === 'string') && isValidWifiPassword(security, value);
        },
        defaultMessage: () => WIFI_MESSAGES.PASSWORD_INVALID,
      },
    },
    options,
  );

const hasSsid = (wifi: RestaurantWifiInput): boolean => wifi.ssid !== null && wifi.ssid !== undefined;

/**
 * Guests' Wi-Fi of the table card, always sent whole. A null (or omitted) `ssid`
 * removes the Wi-Fi: password, security and hidden flag go back to their defaults.
 */
@InputType()
export class RestaurantWifiInput {
  @IsOptional()
  @IsString()
  @Length(WIFI_LIMITS.SSID_MIN, COLUMN_LENGTH.WIFI_SSID)
  @Field(() => String, { nullable: true, description: 'Network name (1-32 characters); null removes the Wi-Fi' })
  ssid?: string | null;

  @ValidateIf(hasSsid)
  @IsWifiPasswordForSecurity()
  @Field(() => String, {
    nullable: true,
    description: 'WPA: 8-63 characters. WEP: 5 or 13 characters, or 10 or 26 hex digits. NONE: empty',
  })
  password?: string | null;

  @IsEnum(WifiSecurity)
  @Field(() => WifiSecurity, { defaultValue: WifiSecurity.WPA })
  security: WifiSecurity = WifiSecurity.WPA;

  @IsBoolean()
  @Field(() => Boolean, { defaultValue: false, description: 'The network does not broadcast its name' })
  hidden: boolean = false;
}
