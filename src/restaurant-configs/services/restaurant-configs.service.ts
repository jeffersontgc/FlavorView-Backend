import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RESTAURANT_MESSAGES } from '../../utils/constants.js';
import type { MenuTemplate } from '../../utils/enums/menu-template.js';
import { RestaurantConfig } from '../restaurant-configs.entity.js';

@Injectable()
export class RestaurantConfigsService {
  constructor(
    @InjectRepository(RestaurantConfig)
    private readonly configRepo: Repository<RestaurantConfig>,
  ) {}

  async findByRestaurantId(restaurantId: number): Promise<RestaurantConfig> {
    const config = await this.configRepo.findOne({ where: { restaurantId } });
    if (!config) throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
    return config;
  }

  async updateMenuTemplate(
    restaurantId: number,
    template: MenuTemplate,
  ): Promise<RestaurantConfig> {
    const config = await this.findByRestaurantId(restaurantId);
    config.menuTemplate = template;
    return this.configRepo.save(config);
  }
}
