import { Field, InputType } from '@nestjs/graphql';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { COLUMN_LENGTH, PASSWORD_MAX_LENGTH } from '../../utils/constants.js';

// Emails are stored lower-cased (seeds and user creation normalize them too).
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

@InputType()
export class SignInInput {
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(COLUMN_LENGTH.EMAIL)
  @Field(() => String)
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  @Field(() => String)
  password: string;
}
