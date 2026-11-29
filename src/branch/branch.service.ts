import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { PrismaService } from '../prisma/prisma.service';
import { generateUniqueCode } from '../utils/code-generator/code.generator';
import { ok } from '../utils/response/response';
import { AccountsService } from '../accounts/accounts.service';

@Injectable()
export class BranchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async create(createBranchDto: CreateBranchDto) {
    const branch = await this.prisma.branch.create({
      data: {
        name: createBranchDto.name,
        address: createBranchDto.address,
        code: await generateUniqueCode(this.prisma.branch, 'branch'),
      },
    });
    return ok('Branch created successfully', branch);
  }

  async findAll() {
    const branches = await this.prisma.branch.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return ok('All branches returned successfully', branches);
  }

  async findOne(id: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id, deletedAt: null },
    });
    if (!branch) {
      throw new NotFoundException(`Branch with id ${id} not found`);
    }
    return ok('Branch returned successfully', branch);
  }

  async update(id: string, updateBranchDto: UpdateBranchDto) {
    await this.findOne(id);
    const { cashAccountId } = updateBranchDto;
    const data = {
      name: updateBranchDto.name,
      address: updateBranchDto.address,
      cashAccountId, // undefined = unchanged, null = back to acc-1101
    };
    // A new cash box is checked under the chart lock, so the account can't be
    // deleted / lose isCash / get a child while the branch starts using it.
    const branch =
      cashAccountId === undefined
        ? await this.prisma.branch.update({ where: { id }, data })
        : await this.accounts.lockedTransaction(async (tx) => {
            if (cashAccountId !== null) {
              await this.accounts.assertCashAccount(tx, cashAccountId);
            }
            return tx.branch.update({ where: { id }, data });
          });
    return ok('Branch updated successfully', branch);
  }

  async remove(id: string) {
    await this.findOne(id);
    await this.prisma.branch.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return ok('Branch deleted successfully', null);
  }
}
