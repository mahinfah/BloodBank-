import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { pageOf } from '../common/dtos.js';
import { Patient } from '../db/index.js';
import type {
  CreatePatientDto,
  QueryPatientDto,
  UpdatePatientDto,
} from './dtos/patient.dto.js';

/** The owner always comes from the login. Someone else's patient looks like it does not exist. */
@Injectable()
export class PatientsService {
  constructor(
    @InjectRepository(Patient) private readonly patients: Repository<Patient>,
  ) {}

  create(requesterId: number, dto: CreatePatientDto) {
    return this.patients.save(this.patients.create({ ...dto, requesterId }));
  }

  async findAll(requesterId: number, q: QueryPatientDto) {
    const found = await this.patients.findAndCount({
      where: {
        requesterId,
        ...(q.search && { name: ILike(`%${q.search}%`) }),
      },
      order: { id: 'DESC' },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return pageOf(found, q);
  }

  async findOne(requesterId: number, id: number) {
    const patient = await this.patients.findOneBy({ id, requesterId });
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  async update(requesterId: number, id: number, dto: UpdatePatientDto) {
    const patient = await this.findOne(requesterId, id);
    return this.patients.save(this.patients.merge(patient, dto));
  }

  async remove(requesterId: number, id: number) {
    await this.patients.remove(await this.findOne(requesterId, id));
  }
}
