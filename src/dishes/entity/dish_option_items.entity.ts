import { Field, Float, Int, ObjectType } from '@nestjs/graphql';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { COLUMN_LENGTH, MONEY_COLUMN } from '../../utils/constants.js';
import { decimalTransformer } from '../../utils/transformers.js';
import { DishOption } from './dish_options.entity.js';

@Entity({ name: 'dish_option_items' })
@Index('IDX_dish_option_items_dish_option_id', ['dishOptionId'])
@Check('CHK_dish_option_items_additional_price', '"additional_price" >= 0')
@ObjectType()
export class DishOptionItem {
  @PrimaryGeneratedColumn({
    primaryKeyConstraintName: 'PK_dish_option_items',
  })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  @Column({ name: 'dish_option_id', type: 'integer' })
  dishOptionId: number;

  @ManyToOne(() => DishOption, (option) => option.items, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'dish_option_id',
    foreignKeyConstraintName: 'FK_dish_option_items_dish_option_id',
  })
  @Field(() => DishOption, { nullable: true })
  dishOption?: Relation<DishOption>;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.NAME })
  @Field(() => String)
  name: string;

  // Added to the dish price when selected, in the restaurant's main currency.
  @Column({
    name: 'additional_price',
    type: 'numeric',
    ...MONEY_COLUMN,
    default: 0,
    transformer: decimalTransformer,
  })
  @Field(() => Float)
  additionalPrice: number;

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  @Field(() => Int)
  sortOrder: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  @Field(() => Date)
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  @Field(() => Date)
  updatedAt: Date;
}
