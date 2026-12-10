import { Activity, Team, User, Workout } from '../models/index.js';
import mongoose from 'mongoose';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && mongoose.isValidObjectId(value);
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Invalid activity');
  const { userId, teamId, type, minutes } = input as Record<string, unknown>;
  if (!isObjectId(userId) || !isObjectId(teamId)) throw httpError(400, 'Valid userId and teamId are required');
  if (typeof type !== 'string' || type.trim() === '' || typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1) {
    throw httpError(400, 'Valid type and minutes are required');
  }
  const [user, team] = await Promise.all([
    User.findById(userId).lean(),
    Team.findById(teamId).lean(),
  ]);
  if (!user || !team) throw httpError(404, 'User or team not found');
  return Activity.create({
    user: user._id,
    team: team._id,
    type: type.trim(),
    minutes,
    points: minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Invalid team');
  const { name, mascot, members } = input as Record<string, unknown>;
  if (typeof name !== 'string' || name.trim() === '') throw httpError(400, 'Team name is required');
  if (typeof mascot !== 'string' || mascot.trim() === '') throw httpError(400, 'Team mascot is required');
  let memberIds: mongoose.Types.ObjectId[] = [];
  if (members !== undefined) {
    if (!Array.isArray(members) || members.some((member) => !isObjectId(member))) {
      throw httpError(400, 'Team members must be valid user IDs');
    }
    memberIds = members.map((member) => new mongoose.Types.ObjectId(member));
  }
  if (memberIds.length > 0) {
    const existingCount = await User.countDocuments({ _id: { $in: memberIds } });
    if (existingCount !== memberIds.length) throw httpError(404, 'One or more team members were not found');
  }
  return Team.create({ name: name.trim(), mascot: mascot.trim(), members: memberIds });
}

export async function getLeaderboard() {
  const [teams, activities] = await Promise.all([
    Team.find().lean(),
    Activity.find().lean(),
  ]);
  return teams
    .map((team) => ({
      teamName: team.name,
      totalPoints: activities
        .filter((activity) => activity.team?.toString() === team._id.toString())
        .reduce((total, activity) => total + activity.points, 0),
    }))
    .sort((left, right) => right.totalPoints - left.totalPoints || left.teamName.localeCompare(right.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  if (!userEmail) throw httpError(400, 'User email is required');
  const user = await User.findOne({ email: userEmail }).lean();
  if (!user) throw httpError(404, 'User not found');
  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const activityFocus = recentActivity?.type === 'strength'
    ? 'strength'
    : recentActivity?.type === 'run' || recentActivity?.type === 'cycle'
      ? 'endurance'
      : recentActivity?.type === 'walk'
        ? 'mobility'
        : user.fitnessGoal;
  const focus = activityFocus || user.fitnessGoal;
  const matching = await Workout.find({ focus }).lean();
  const suggestions = matching.length > 0 ? matching : await Workout.find().lean();
  return suggestions.map((workout, index) => ({
    ...workout,
    reason: index === 0
      ? `Recommended for ${user.name}'s ${focus} goal${recentActivity ? ` based on recent ${recentActivity.type} activity` : ' and recent activity pattern'}`
      : `Matches ${focus} activity goals`,
  }));
}

export { User };
