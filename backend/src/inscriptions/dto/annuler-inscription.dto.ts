import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/** Annulation d'une facture faite par erreur (administrateur seulement) */
export class AnnulerInscriptionDto {
  @ApiProperty({ example: 'Facture faite deux fois pour le même candidat' })
  @IsString()
  @IsNotEmpty({ message: "Indique la raison de l'annulation" })
  @MaxLength(300, { message: 'La raison est trop longue (300 caractères maximum)' })
  raison!: string;
}