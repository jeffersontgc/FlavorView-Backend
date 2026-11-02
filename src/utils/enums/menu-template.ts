import { registerEnumType } from '@nestjs/graphql';

// Public-menu layout the owner picked (`restaurant_configs.menu_template`).
export enum MenuTemplate {
  CLASICA = 'clasica',
  IMPACTO = 'impacto',
  GALERIA = 'galeria',
  RETRO = 'retro',
  FRESCA = 'fresca',
  MOSAICO = 'mosaico',
  FEED = 'feed',
  CRISTAL = 'cristal',
  MERCADO = 'mercado',
  LATERAL = 'lateral',
}

registerEnumType(MenuTemplate, { name: 'MenuTemplate' });
