import { Equals, IsBoolean, IsEmail, IsOptional, IsString, Matches, MinLength, Length, IsIn, MaxLength } from 'class-validator';

export class RegisterDto {
  @IsString()
  @Matches(/^\+?[0-9]{7,15}$/, { message: 'phone must be a valid international phone number' })
  phone: string;

  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6, { message: 'password must be at least 6 characters' })
  password: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  // Zana is for adults only (Terms and Privacy Policy: 18+). The signup
  // forms ask for this explicitly, and the server refuses without it so
  // an account can't be created for someone who never confirmed.
  @Equals(true, { message: 'You must confirm you are 18 years or older to create an account' })
  confirmedAdult: boolean;

  @IsOptional()
  @IsBoolean()
  marketingConsent?: boolean;
}

export class RegisterDriverDto {
  @IsString()
  @Matches(/^\+?[0-9]{7,15}$/, { message: 'phone must be a valid international phone number' })
  phone: string;

  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6, { message: 'password must be at least 6 characters' })
  password: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsString()
  vehicle: string;

  // Chosen from the vehicle catalogue (all optional: older app versions send only `vehicle`).
  @IsOptional() @IsString() @MaxLength(60) vehicleMake?: string;
  @IsOptional() @IsString() @MaxLength(60) vehicleModel?: string;
  @IsOptional() @IsString() @MaxLength(30) vehicleColor?: string;
  @IsOptional() @IsString() @MaxLength(30) vehicleBodyType?: string;

  @IsString()
  plate: string;

  @IsString()
  serviceType: 'BIKE' | 'ECONOMY' | 'COMFORT';

  // A bicycle courier: deliveries only, no plate, licence or insurance.
  @IsOptional()
  @IsIn(['BICYCLE'])
  vehicleKind?: 'BICYCLE';

  // Zana is for adults only (Terms and Privacy Policy: 18+). The signup
  // forms ask for this explicitly, and the server refuses without it so
  // an account can't be created for someone who never confirmed.
  @Equals(true, { message: 'You must confirm you are 18 years or older to create an account' })
  confirmedAdult: boolean;
}

export class LoginDto {
  // Accepts either a phone number or an email in the same field.
  @IsString()
  identifier: string;

  @IsString()
  password: string;

  // Trust this phone/browser for 30 days so the next sign-in is one tap.
  @IsOptional()
  @IsBoolean()
  rememberDevice?: boolean;

  @IsOptional()
  @IsString()
  @Length(1, 80)
  deviceLabel?: string;
}


export class RecoverAdminDto {
  @IsString()
  @Matches(/^\\+?[0-9]{7,15}$/, { message: 'phone must be a valid international phone number' })
  phone: string;

  @IsEmail()
  email: string;

  @IsString()
  @MinLength(12, { message: 'admin password must be at least 12 characters' })
  password: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsString()
  @MinLength(16, { message: 'recovery secret must be at least 16 characters' })
  recoverySecret: string;
}
