import { fail, type Result } from "../../../lib/ipc/result";
import { validateName } from "../../../lib/names";
import type { Team } from "./models";
import type { TeamRepository } from "./repository";

export class TeamService {
  constructor(private readonly repository: TeamRepository) {}

  create(organizationId: string, name: string): Promise<Result<Team>> {
    const valid = validateName(name, "Team name");
    return valid.failure ? Promise.resolve(fail(valid.failure)) : this.repository.create(organizationId, valid.name);
  }

  rename(team: Team, name: string): Promise<Result<Team>> {
    const valid = validateName(name, "Team name");
    return valid.failure ? Promise.resolve(fail(valid.failure)) : this.repository.rename(team.id, valid.name);
  }
}
