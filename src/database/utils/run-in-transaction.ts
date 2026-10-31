import type { DataSource, EntityManager } from 'typeorm';

/**
 * Runs `work` in one database transaction: committed when it resolves, rolled
 * back when it throws (the error is rethrown), and the connection is always
 * released. Every write inside must go through the `manager` it receives,
 * including the services it calls.
 */
export const runInTransaction = async <T>(
  dataSource: DataSource,
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> => {
  const queryRunner = dataSource.createQueryRunner();
  await queryRunner.connect();
  await queryRunner.startTransaction();

  try {
    const result = await work(queryRunner.manager);
    await queryRunner.commitTransaction();
    return result;
  } catch (error) {
    await queryRunner.rollbackTransaction();
    throw error;
  } finally {
    await queryRunner.release();
  }
};
