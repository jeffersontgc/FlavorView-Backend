import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role as RoleType } from '../../utils/roles.js';
import { Role } from '../roles.entity.js';

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
  ) {}

  findByValue(value: RoleType): Promise<Role | null> {
    return this.roleRepository.findOne({ where: { value } });
  }
}
