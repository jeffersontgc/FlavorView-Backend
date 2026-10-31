import { Field, Int, ObjectType } from '@nestjs/graphql';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { COLUMN_LENGTH } from '../../utils/constants.js';
import { DishOptionItem } from './dish_option_items.entity.js';
import { Dish } from './dishes.entity.js';

@Entity({ name: 'dish_options' })
@Index('IDX_dish_options_dish_id', ['dishId'])
@Check(
  'CHK_dish_options_selections',
  '"min_selections" >= 0 AND "max_selections" >= "min_selections"',
)
@ObjectType()
export class DishOption {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_dish_options' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  @Column({ name: 'dish_id', type: 'integer' })
  dishId: number;

  @ManyToOne(() => Dish, (dish) => dish.options, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'dish_id',
    foreignKeyConstraintName: 'FK_dish_options_dish_id',
  })
  @Field(() => Dish, { nullable: true })
  dish?: Relation<Dish>;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.NAME })
  @Field(() => String)
  name: string;

  @Column({ name: 'is_required', type: 'boolean', default: false })
  @Field(() => Boolean)
  isRequired: boolean;

  @Column({ name: 'min_selections', type: 'integer', default: 0 })
  @Field(() => Int)
  minSelections: number;

  @Column({ name: 'max_selections', type: 'integer', default: 1 })
  @Field(() => Int)
  maxSelections: number;

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  @Field(() => Int)
  sortOrder: number;

  @OneToMany(() => DishOptionItem, (item) => item.dishOption)
  @Field(() => [DishOptionItem], { nullable: true })
  items?: Relation<DishOptionItem[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  @Field(() => Date)
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  @Field(() => Date)
  updatedAt: Date;
}
