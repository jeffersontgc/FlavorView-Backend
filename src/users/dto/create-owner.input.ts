import { Field, InputType } from '@nestjs/graphql';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  IsStrongPassword,
  MaxLength,
} from 'class-validator';
import {
  COLUMN_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_POLICY,
} from '../../utils/constants.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Emails are stored lower-cased: sign-in looks them up the same way.
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/**
 * The owner account of a restaurant. The restaurant is not part of the input:
 * it is the one being created (createRestaurant) or the one named by the
 * operation (createRestaurantOwner).
 */
@InputType()
export class CreateOwnerInput {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(COLUMN_LENGTH.PERSON_NAME)
  @Field(() => String)
  firstName: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(COLUMN_LENGTH.PERSON_NAME)
  @Field(() => String)
  lastName: string;

  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(COLUMN_LENGTH.EMAIL)
  @Field(() => String)
  email: string;

  @IsStrongPassword(PASSWORD_POLICY, {
    message: `password must have at least ${PASSWORD_POLICY.minLength} characters, an upper-case letter, a lower-case letter and a number`,
  })
  @MaxLength(PASSWORD_MAX_LENGTH)
  @Field(() => String, { description: 'Initial password, chosen by the root user' })
  password: string;
}
