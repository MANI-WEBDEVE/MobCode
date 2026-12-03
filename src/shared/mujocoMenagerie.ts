export interface MenagerieRobotEntry {
  id: string;
  repoFolder: string;
  name: string;
  brand: string;
  sceneFile: string;
  robotFile: string;
  workspaceFolder: string;
  category: 'Manipulation' | 'Quadruped' | 'Humanoid';
  dof: string;
  description: string;
}

export const MUJOCO_MENAGERIE_ROBOTS: MenagerieRobotEntry[] = [
  {
    id: 'franka_emika_panda',
    repoFolder: 'franka_emika_panda',
    name: 'Franka Emika Panda',
    brand: 'Official Menagerie CAD',
    sceneFile: 'scene.xml',
    robotFile: 'panda.xml',
    workspaceFolder: 'menagerie/franka_emika_panda',
    category: 'Manipulation',
    dof: '7-DOF Arm + Gripper',
    description: 'Official Google DeepMind Franka Emika Panda with real STL/OBJ CAD meshes.',
  },
  {
    id: 'unitree_go2',
    repoFolder: 'unitree_go2',
    name: 'Unitree Go2',
    brand: 'Official Menagerie CAD',
    sceneFile: 'scene.xml',
    robotFile: 'go2.xml',
    workspaceFolder: 'menagerie/unitree_go2',
    category: 'Quadruped',
    dof: '12-DOF Quadruped',
    description: 'Official Unitree Go2 quadruped robot dog with real CAD body & leg meshes.',
  },
  {
    id: 'unitree_g1',
    repoFolder: 'unitree_g1',
    name: 'Unitree G1 Humanoid',
    brand: 'Official Menagerie CAD',
    sceneFile: 'scene.xml',
    robotFile: 'g1.xml',
    workspaceFolder: 'menagerie/unitree_g1',
    category: 'Humanoid',
    dof: '29-DOF Humanoid',
    description: 'Official Unitree G1 compact humanoid with real CAD STL links.',
  },
  {
    id: 'universal_robots_ur5e',
    repoFolder: 'universal_robots_ur5e',
    name: 'Universal Robots UR5e',
    brand: 'Official Menagerie CAD',
    sceneFile: 'scene.xml',
    robotFile: 'ur5e.xml',
    workspaceFolder: 'menagerie/universal_robots_ur5e',
    category: 'Manipulation',
    dof: '6-DOF Industrial Arm',
    description: 'Official UR5e 6-DOF collaborative robot arm with real CAD meshes.',
  },
  {
    id: 'unitree_h1',
    repoFolder: 'unitree_h1',
    name: 'Unitree H1 Humanoid',
    brand: 'Official Menagerie CAD',
    sceneFile: 'scene.xml',
    robotFile: 'h1.xml',
    workspaceFolder: 'menagerie/unitree_h1',
    category: 'Humanoid',
    dof: '19-DOF Full Humanoid',
    description: 'Official full-size Unitree H1 bipedal humanoid with real CAD meshes.',
  },
];

/**
 * Infers which official Google DeepMind MuJoCo Menagerie robot folder an XML belongs to
 * so even standalone pasted XMLs (like panda.xml or go2.xml) automatically resolve their real CAD meshes.
 */
export function detectMenagerieRepoFolder(xml: string, entryPath = ''): string | null {
  const commentMatch = xml.match(/<!--\s*menagerie\s*:\s*([a-zA-Z0-9_-]+)\s*-->/i);
  if (commentMatch?.[1]) {
    return commentMatch[1];
  }

  const normalizedPath = entryPath.replace(/\\/g, '/').toLowerCase();
  for (const robot of MUJOCO_MENAGERIE_ROBOTS) {
    if (normalizedPath.includes(robot.repoFolder)) {
      return robot.repoFolder;
    }
  }

  const head = xml.slice(0, 12000).toLowerCase();
  const modelMatch = head.match(/<\s*mujoco[^>]*model\s*=\s*["']([^"']+)["']/i);
  const modelName = (modelMatch?.[1] || '').toLowerCase();

  if (
    modelName.includes('panda') ||
    modelName.includes('franka') ||
    head.includes('link5_collision_0.obj') ||
    head.includes('link0_0.obj') ||
    (head.includes('link0.stl') && head.includes('link7.stl')) ||
    (head.includes('link0.stl') && head.includes('hand.stl'))
  ) {
    return 'franka_emika_panda';
  }

  if (
    modelName.includes('go2') ||
    (head.includes('base_0.obj') && head.includes('hip_0.obj') && head.includes('calf_0.obj'))
  ) {
    return 'unitree_go2';
  }

  if (
    modelName.includes('g1') ||
    head.includes('pelvis_contour_link.stl')
  ) {
    return 'unitree_g1';
  }

  if (
    modelName.includes('ur5e') ||
    (head.includes('upperarm_0.obj') && head.includes('forearm_0.obj') && head.includes('wrist1_0.obj'))
  ) {
    return 'universal_robots_ur5e';
  }

  if (
    modelName === 'h1' ||
    modelName.startsWith('h1 ') ||
    (head.includes('torso_link.stl') && head.includes('pelvis.stl'))
  ) {
    return 'unitree_h1';
  }

  if (modelName.includes('a1') && head.includes('trunk.obj')) {
    return 'unitree_a1';
  }

  if (modelName.includes('spot') && head.includes('body_0.obj')) {
    return 'boston_dynamics_spot';
  }

  return null;
}

const ROBOT_DESCRIPTION_ALIASES: Record<string, string> = {
  panda: 'franka_emika_panda',
  panda_mj_description: 'franka_emika_panda',
  franka_panda: 'franka_emika_panda',
  franka_emika_panda: 'franka_emika_panda',
  franka_mj_description: 'franka_emika_panda',
  go2: 'unitree_go2',
  go2_mj_description: 'unitree_go2',
  unitree_go2: 'unitree_go2',
  g1: 'unitree_g1',
  g1_mj_description: 'unitree_g1',
  unitree_g1: 'unitree_g1',
  ur5e: 'universal_robots_ur5e',
  ur5e_mj_description: 'universal_robots_ur5e',
  universal_robots_ur5e: 'universal_robots_ur5e',
  h1: 'unitree_h1',
  h1_mj_description: 'unitree_h1',
  unitree_h1: 'unitree_h1',
};

/**
 * Resolves a robot_descriptions name (e.g. "panda_mj_description") or path
 * (e.g. "/mnt/inam/Physical-robots/franka_emika_panda/scene.xml") to an official
 * Google DeepMind MuJoCo Menagerie robot entry.
 */
export function resolveMenagerieRobot(nameOrPath: string): MenagerieRobotEntry | null {
  const norm = String(nameOrPath || '')
    .trim()
    .replace(/\\/g, '/')
    .toLowerCase();
  if (!norm) return null;

  const directRepo = ROBOT_DESCRIPTION_ALIASES[norm];
  if (directRepo) {
    return MUJOCO_MENAGERIE_ROBOTS.find((r) => r.repoFolder === directRepo) ?? null;
  }

  for (const robot of MUJOCO_MENAGERIE_ROBOTS) {
    if (
      norm === robot.id ||
      norm === robot.repoFolder ||
      norm.includes(`/${robot.repoFolder}/`) ||
      norm.startsWith(`${robot.repoFolder}/`) ||
      norm.includes(robot.repoFolder)
    ) {
      return robot;
    }
  }

  for (const [alias, repo] of Object.entries(ROBOT_DESCRIPTION_ALIASES)) {
    if (norm.includes(alias)) {
      return MUJOCO_MENAGERIE_ROBOTS.find((r) => r.repoFolder === repo) ?? null;
    }
  }

  return null;
}

