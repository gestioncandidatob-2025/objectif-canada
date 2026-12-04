import { IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({ example: 'aicha@objectifcanada.com', description: "Email de l'utilisateur" })
  @IsEmail({}, { message: 'Email invalide' })
  email!: string;

  @ApiProperty({ example: 'MonMotDePasse123', description: "Mot de passe de l'utilisateur" })
  @IsNotEmpty({ message: 'Le mot de passe est obligatoire' })
  motDePasse!: string;

  @ApiPropertyOptional({
    description:
      "Centre choisi, quand le même email a un compte dans plusieurs centres (réponse « choixCentre » de la connexion). « hreff » pour l'espace super admin.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  centreId?: string;
}

/** Passer à un autre de ses centres sans retaper le mot de passe */
export class SwitchCenterDto {
  @ApiProperty({ description: "Identifiant du centre (ou « hreff » pour l'espace super admin)" })
  @IsString()
  @IsNotEmpty({ message: 'Choisis un centre' })
  @MaxLength(40)
  centreId!: string;
}