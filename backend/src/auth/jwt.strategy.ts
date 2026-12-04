import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET') as string,
    });
  }

  async validate(payload: {
    sub: string;
    email: string;
    role: string;
    centreId?: string;
    centres?: string[];
  }) {
    return {
      userId: payload.sub,
      email: payload.email,
      role: payload.role,
      centreId: payload.centreId,
      // Centres où la personne peut passer sans retaper son mot de passe
      centres: payload.centres,
    };
  }
}