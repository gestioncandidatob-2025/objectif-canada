import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { CentresService } from '../centres/centres.service';
import { StatutCentre } from '../centres/schemas/centre.schema';
import { Role, UserDocument } from '../users/schemas/user.schema';
import { RegisterCenterDto } from './dto/register-center.dto';

/** Clé du compte super admin dans la liste des centres */
export const CLE_SUPER_ADMIN = 'hreff';

type AccesCentre = { cle: string; user: UserDocument; nomCentre: string | undefined };

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private centresService: CentresService,
  ) {}

  /**
   * Connexion. Une même personne peut avoir un compte dans plusieurs centres
   * avec le même email :
   * - un seul compte correspond au mot de passe → connexion directe ;
   * - plusieurs → on renvoie la liste des centres (choixCentre), et la
   *   personne se reconnecte en précisant le centre choisi (centreId).
   * Le super admin apparaît dans la liste sous la clé "hreff".
   */
  async login(email: string, motDePasse: string, centreChoisi?: string) {
    // 1. Les comptes de cet email dont le mot de passe correspond
    const valides: UserDocument[] = [];
    for (const compte of await this.usersService.findAllByEmail(email)) {
      if (await bcrypt.compare(motDePasse, compte.motDePasse)) valides.push(compte);
    }
    if (valides.length === 0) {
      throw new UnauthorizedException('Email ou mot de passe incorrect');
    }

    // 2. On écarte les centres suspendus
    const acces = await this.accesActifs(valides);
    if (acces.length === 0) {
      throw new UnauthorizedException('Ce centre est suspendu. Contacte HREFF pour le réactiver.');
    }

    // 3. Quel compte ouvrir ?
    let choisi: AccesCentre | undefined;
    if (centreChoisi) {
      choisi = acces.find((a) => a.cle === centreChoisi);
      if (!choisi) throw new UnauthorizedException("Tu n'as pas accès à ce centre");
    } else if (acces.length === 1) {
      choisi = acces[0];
    } else {
      return { choixCentre: true, centres: acces.map((a) => this.resumeAcces(a)) };
    }

    return this.ouvrirSession(choisi, acces);
  }

  /**
   * Passer à un autre de ses centres sans retaper le mot de passe. Seuls les
   * centres dont le compte a le même mot de passe (vérifié à la connexion,
   * et gardé dans le jeton) sont autorisés.
   */
  async changerDeCentre(utilisateur: { email: string; centres?: string[] }, centreChoisi: string) {
    if (!utilisateur.centres?.includes(centreChoisi)) {
      throw new ForbiddenException("Tu n'as pas accès à ce centre");
    }
    const comptes = (await this.usersService.findAllByEmail(utilisateur.email)).filter((c) =>
      utilisateur.centres!.includes(this.cleDuCompte(c)),
    );
    const acces = await this.accesActifs(comptes);
    const choisi = acces.find((a) => a.cle === centreChoisi);
    if (!choisi) {
      throw new ForbiddenException('Ce centre est suspendu ou introuvable');
    }
    return this.ouvrirSession(choisi, acces);
  }

  /** "hreff" pour le super admin, sinon l'identifiant du centre */
  private cleDuCompte(compte: UserDocument) {
    return compte.centreId ? String(compte.centreId) : CLE_SUPER_ADMIN;
  }

  private async accesActifs(comptes: UserDocument[]): Promise<AccesCentre[]> {
    const acces: AccesCentre[] = [];
    for (const compte of comptes) {
      if (!compte.centreId) {
        acces.push({ cle: CLE_SUPER_ADMIN, user: compte, nomCentre: undefined });
        continue;
      }
      const centre = await this.centresService.trouverParId(String(compte.centreId)).catch(() => null);
      if (!centre || centre.statut === StatutCentre.SUSPENDU) continue;
      acces.push({ cle: String(compte.centreId), user: compte, nomCentre: centre.nom });
    }
    return acces;
  }

  private resumeAcces(a: AccesCentre) {
    return { centreId: a.cle, nomCentre: a.nomCentre ?? 'Espace HREFF', role: a.user.role };
  }

  /** Jeton JWT et informations renvoyées au navigateur */
  private async ouvrirSession(choisi: AccesCentre, acces: AccesCentre[]) {
    const user = choisi.user;
    // Le centre est inscrit dans le jeton : toutes les requêtes suivantes
    // seront limitées à ce centre (absent pour le super administrateur).
    // "centres" : les autres centres où la personne peut passer sans mot de passe.
    const payload = {
      sub: user._id,
      email: user.email,
      role: user.role,
      centreId: user.centreId ? String(user.centreId) : undefined,
      centres: acces.length > 1 ? acces.map((a) => a.cle) : undefined,
    };
    const token = await this.jwtService.signAsync(payload);

    return {
      token,
      user: {
        id: user._id,
        nom: user.nom,
        email: user.email,
        role: user.role,
        centreId: user.centreId,
        nomCentre: choisi.nomCentre,
        emailVerifie: user.emailVerifie,
      },
      // Liste des centres de la personne (seulement si elle en a plusieurs)
      centres: acces.length > 1 ? acces.map((a) => this.resumeAcces(a)) : [],
    };
  }

  /**
   * Inscription publique d'un centre : crée le centre et son premier
   * administrateur (sans vérification d'email), puis connecte directement
   * la personne (même réponse que /auth/login). L'email peut déjà avoir un
   * compte dans un autre centre (même personne, plusieurs centres).
   */
  async inscrireCentre(dto: RegisterCenterDto) {
    // 1. Créer le centre (refusé si le nom existe déjà)
    const centre = await this.centresService.creer({
      nom: dto.nomCentre,
      telephone: dto.telephone,
    });

    // 2. Créer l'administrateur du centre. Son email est considéré comme
    //    vérifié : aucun code n'est envoyé. Si ça échoue, on supprime le centre
    //    pour ne pas laisser un centre sans personne pour s'y connecter.
    try {
      await this.usersService.create(
        { nom: dto.nom, email: dto.email, motDePasse: dto.motDePasse, role: Role.ADMIN },
        String(centre._id),
        { sansVerificationEmail: true },
      );
    } catch (erreur) {
      await this.centresService.supprimer(String(centre._id));
      throw erreur;
    }

    // 3. Connecter directement la personne sur ce nouveau centre
    return this.login(dto.email, dto.motDePasse, String(centre._id));
  }

  verifierEmail(email: string, code: string) {
    return this.usersService.verifierEmail(email, code);
  }

  renvoyerCodeVerification(email: string) {
    return this.usersService.renvoyerCodeVerification(email);
  }

  demanderReinitialisationMotDePasse(email: string) {
    return this.usersService.demanderReinitialisationMotDePasse(email);
  }

  reinitialiserMotDePasse(email: string, code: string, nouveauMotDePasse: string) {
    return this.usersService.reinitialiserMotDePasse(email, code, nouveauMotDePasse);
  }
}