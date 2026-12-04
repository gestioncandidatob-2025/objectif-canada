import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { User, UserDocument, Role } from './schemas/user.schema';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { MailService } from '../mail/mail.service';

function genererCode6Chiffres(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

@Injectable()
export class UsersService implements OnModuleInit {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private mailService: MailService,
  ) {}

  /**
   * Avant, un email était unique sur toute la plateforme (index « email_1 »).
   * Maintenant, une même personne peut avoir un compte dans plusieurs centres :
   * l'email est unique seulement à l'intérieur d'un centre. On retire donc
   * l'ancien index une fois, au démarrage, puis on crée le nouveau.
   */
  async onModuleInit() {
    try {
      const index = await this.userModel.collection.indexes();
      const ancien = index.find((i) => i.name === 'email_1' && i.unique);
      if (ancien) {
        await this.userModel.collection.dropIndex('email_1');
        this.logger.log("Ancien index « email unique sur toute la plateforme » retiré");
      }
      await this.userModel.createIndexes();
    } catch (erreur) {
      this.logger.error(`Index des emails : ${(erreur as Error).message}`);
    }
  }

  /**
   * Vérifie qu'un mot de passe en clair ne correspond à aucun des mots de passe
   * déjà utilisés par cet utilisateur (mot de passe actuel + historique).
   */
  private async motDePasseDejaUtilise(
    motDePasseClair: string,
    user: UserDocument,
  ): Promise<boolean> {
    const hachesAVerifier = [user.motDePasse, ...(user.historiqueMotsDePasse || [])];
    for (const hache of hachesAVerifier) {
      if (hache && (await bcrypt.compare(motDePasseClair, hache))) {
        return true;
      }
    }
    return false;
  }

  /** Nombre de mots de passe précédents conservés dans l'historique */
  private readonly TAILLE_HISTORIQUE_MOT_DE_PASSE = 5;

  /**
   * Crée un utilisateur dans le centre de l'administrateur connecté.
   * L'email est unique dans ce centre ; la même personne peut avoir un autre
   * compte, avec le même email, dans un autre centre.
   */
  async create(
    createUserDto: CreateUserDto,
    centreId: string,
    options: { sansVerificationEmail?: boolean } = {},
  ) {
    if (await this.existeDansCentre(createUserDto.email, centreId)) {
      throw new ConflictException('Un utilisateur avec cet email existe déjà dans ce centre');
    }

    const motDePasseHache = await bcrypt.hash(createUserDto.motDePasse, 10);

    const user = new this.userModel({
      ...createUserDto,
      motDePasse: motDePasseHache,
      centreId,
      // Le centre qui s'inscrit lui-même n'a pas besoin de vérifier son email
      ...(options.sansVerificationEmail ? { emailVerifie: true } : {}),
    });

    await user.save();

    // Envoie automatiquement un code de vérification d'email au nouvel opérateur
    // (sauf pour le centre qui s'inscrit lui-même)
    if (!options.sansVerificationEmail) {
      await this.genererEtEnvoyerCodeVerification(user);
    }

    return user;
  }

  findAll(centreId: string) {
    return this.userModel.find({ centreId }).select('-motDePasse').exec();
  }

  findOne(id: string, centreId: string) {
    return this.userModel.findOne({ _id: id, centreId }).select('-motDePasse').exec();
  }

  /**
   * Tous les comptes qui ont cet email, dans tous les centres (utilisé à la
   * connexion : on ne connaît pas encore le centre).
   */
  findAllByEmail(email: string) {
    return this.userModel
      .find({ email })
      .sort({ createdAt: 1 })
      .setOptions({ sansCentre: true })
      .exec();
  }

  /** Vrai si cet email a déjà un compte dans ce centre */
  async existeDansCentre(email: string, centreId: string, saufUserId?: string) {
    const filtre: Record<string, unknown> = { email, centreId };
    if (saufUserId) filtre._id = { $ne: saufUserId };
    return Boolean(await this.userModel.exists(filtre).exec());
  }

  /** Emails de tous les utilisateurs d'un centre (admins + secrétariat) */
  async emailsTousLesUtilisateurs(centreId: string): Promise<string[]> {
    const users = await this.userModel.find({ centreId }).select('email').exec();
    return users.map((u) => u.email);
  }

  /** Emails des seuls administrateurs d'un centre */
  async emailsAdmins(centreId: string): Promise<string[]> {
    const users = await this.userModel
      .find({ centreId, role: Role.ADMIN })
      .select('email')
      .exec();
    return users.map((u) => u.email);
  }

  async update(id: string, updateUserDto: UpdateUserDto, centreId: string) {
    const { motDePasse, ...autresChamps } = updateUserDto;

    if (motDePasse) {
      const user = await this.userModel.findOne({ _id: id, centreId });
      if (!user) {
        throw new NotFoundException('Utilisateur introuvable');
      }
      if (await this.motDePasseDejaUtilise(motDePasse, user)) {
        throw new ConflictException(
          'Ce mot de passe a déjà été utilisé. Choisis-en un différent.',
        );
      }
      user.historiqueMotsDePasse = [
        user.motDePasse,
        ...(user.historiqueMotsDePasse || []),
      ].slice(0, this.TAILLE_HISTORIQUE_MOT_DE_PASSE);
      user.motDePasse = await bcrypt.hash(motDePasse, 10);
      Object.assign(user, autresChamps);
      await user.save();
      const { motDePasse: _omis, ...userSansMotDePasse } = user.toObject();
      return userSansMotDePasse;
    }

    const user = await this.userModel
      .findOneAndUpdate({ _id: id, centreId }, autresChamps, { new: true })
      .select('-motDePasse')
      .exec();
    if (!user) {
      throw new NotFoundException('Utilisateur introuvable');
    }
    return user;
  }

  async remove(id: string, centreId: string) {
    const user = await this.userModel.findOneAndDelete({ _id: id, centreId }).exec();
    if (!user) {
      throw new NotFoundException('Utilisateur introuvable');
    }
    return user;
  }

  // ---- Vérification d'email ----

  async genererEtEnvoyerCodeVerification(user: UserDocument) {
    const code = genererCode6Chiffres();
    user.codeVerificationEmail = await bcrypt.hash(code, 10);
    user.codeVerificationExpiration = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h
    await user.save();

    await this.mailService.envoyer({
      to: user.email,
      subject: 'Vérifie ton adresse email',
      htmlContent: `
        <p>Bonjour ${user.nom},</p>
        <p>Ton compte opérateur vient d'être créé. Voici ton code de vérification d'email :</p>
        <p style="font-size: 28px; font-weight: bold; letter-spacing: 4px;">${code}</p>
        <p>Ce code est valable 24 heures.</p>
      `,
    });
  }

  /** Un nouveau code pour chaque compte de cet email qui n'est pas encore vérifié */
  async renvoyerCodeVerification(email: string) {
    const comptes = await this.findAllByEmail(email);
    if (comptes.length === 0) {
      throw new NotFoundException('Utilisateur introuvable');
    }
    const aVerifier = comptes.filter((u) => !u.emailVerifie);
    if (aVerifier.length === 0) {
      throw new BadRequestException('Cet email est déjà vérifié');
    }
    for (const user of aVerifier) {
      await this.genererEtEnvoyerCodeVerification(user);
    }
    return { message: 'Un nouveau code de vérification a été envoyé' };
  }

  /** Le code reçu vérifie le compte (dans le bon centre) auquel il a été envoyé */
  async verifierEmail(email: string, code: string) {
    const comptes = await this.findAllByEmail(email);
    let codeExpire = false;
    for (const user of comptes) {
      if (!user.codeVerificationEmail || !user.codeVerificationExpiration) continue;
      if (!(await bcrypt.compare(code, user.codeVerificationEmail))) continue;
      if (user.codeVerificationExpiration < new Date()) {
        codeExpire = true;
        continue;
      }
      user.emailVerifie = true;
      user.codeVerificationEmail = undefined;
      user.codeVerificationExpiration = undefined;
      await user.save();
      return { message: 'Email vérifié avec succès' };
    }
    if (codeExpire) {
      throw new BadRequestException('Ce code a expiré, demande-en un nouveau');
    }
    throw new BadRequestException('Code de vérification invalide');
  }

  // ---- Réinitialisation de mot de passe ----

  /**
   * Un seul code, envoyé une fois. Il change le mot de passe de TOUS les
   * comptes de cet email (une personne qui a plusieurs centres garde ainsi
   * le même mot de passe partout).
   */
  async demanderReinitialisationMotDePasse(email: string) {
    const comptes = await this.findAllByEmail(email);
    // On ne révèle jamais si l'email existe ou non (sécurité)
    if (comptes.length === 0) {
      return {
        message: 'Si cet email existe, un code de réinitialisation a été envoyé',
      };
    }

    const code = genererCode6Chiffres();
    const codeHache = await bcrypt.hash(code, 10);
    const expiration = new Date(Date.now() + 60 * 60 * 1000); // 1h
    for (const compte of comptes) {
      compte.codeReinitialisation = codeHache;
      compte.codeReinitialisationExpiration = expiration;
      await compte.save();
    }
    const user = comptes[0];

    await this.mailService.envoyer({
      to: user.email,
      subject: 'Réinitialisation de ton mot de passe',
      htmlContent: `
        <p>Bonjour ${user.nom},</p>
        <p>Voici ton code de réinitialisation de mot de passe :</p>
        <p style="font-size: 28px; font-weight: bold; letter-spacing: 4px;">${code}</p>
        <p>Ce code est valable 1 heure. Si tu n'es pas à l'origine de cette demande, ignore cet email.</p>
      `,
    });

    return {
      message: 'Si cet email existe, un code de réinitialisation a été envoyé',
    };
  }

  async reinitialiserMotDePasse(
    email: string,
    code: string,
    nouveauMotDePasse: string,
  ) {
    // Les comptes de cet email pour lesquels ce code est valable
    const concernes: UserDocument[] = [];
    let codeExpire = false;
    for (const user of await this.findAllByEmail(email)) {
      if (!user.codeReinitialisation || !user.codeReinitialisationExpiration) continue;
      if (!(await bcrypt.compare(code, user.codeReinitialisation))) continue;
      if (user.codeReinitialisationExpiration < new Date()) {
        codeExpire = true;
        continue;
      }
      concernes.push(user);
    }
    if (concernes.length === 0) {
      if (codeExpire) throw new BadRequestException('Ce code a expiré, refais une demande');
      throw new BadRequestException('Code de réinitialisation invalide');
    }

    for (const user of concernes) {
      if (await this.motDePasseDejaUtilise(nouveauMotDePasse, user)) {
        throw new ConflictException(
          'Ce mot de passe a déjà été utilisé. Choisis-en un différent.',
        );
      }
    }

    const nouveauHache = await bcrypt.hash(nouveauMotDePasse, 10);
    for (const user of concernes) {
      user.historiqueMotsDePasse = [
        user.motDePasse,
        ...(user.historiqueMotsDePasse || []),
      ].slice(0, this.TAILLE_HISTORIQUE_MOT_DE_PASSE);
      user.motDePasse = nouveauHache;
      user.codeReinitialisation = undefined;
      user.codeReinitialisationExpiration = undefined;
      await user.save();
    }

    return { message: 'Mot de passe réinitialisé avec succès' };
  }
}