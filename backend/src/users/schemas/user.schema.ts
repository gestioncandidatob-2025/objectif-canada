import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { centrePlugin } from '../../common/centre.plugin';

export type UserDocument = HydratedDocument<User>;

export enum Role {
  SECRETARIAT = 'secretariat',
  ADMIN = 'admin',
  // Équipe de la plateforme : gère les centres, n'appartient à aucun centre
  SUPER_ADMIN = 'super_admin',
}

@Schema({ timestamps: true })
export class User {
  // Centre de l'utilisateur. Absent uniquement pour le super administrateur.
  // Un compte = un centre. Une même personne peut avoir un compte dans
  // plusieurs centres avec le même email (l'email est unique DANS un centre).
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Centre', index: true })
  centreId?: Types.ObjectId;

  @Prop({ required: true })
  nom!: string;

  @Prop({ required: true })
  email!: string;

  @Prop({ required: true })
  motDePasse!: string;

  @Prop({ type: String, enum: Role, required: true, default: Role.SECRETARIAT })
  role!: Role;

  // Vérification d'email (code à 6 chiffres envoyé à la création du compte)
  @Prop({ default: false })
  emailVerifie!: boolean;

  @Prop()
  codeVerificationEmail?: string;

  @Prop()
  codeVerificationExpiration?: Date;

  // Réinitialisation de mot de passe (code à 6 chiffres, valable 1h)
  @Prop()
  codeReinitialisation?: string;

  @Prop()
  codeReinitialisationExpiration?: Date;

  // Historique des mots de passe déjà utilisés (empêche la réutilisation)
  @Prop({ type: [String], default: [] })
  historiqueMotsDePasse!: string[];
}

export const UserSchema = SchemaFactory.createForClass(User);
// Un email ne peut exister qu'une fois par centre (et une fois chez les super admins)
UserSchema.index({ email: 1, centreId: 1 }, { unique: true, name: 'email_centre_unique' });
UserSchema.plugin(centrePlugin, {
  sansCentreAutorise: (doc) => doc.role === Role.SUPER_ADMIN,
});