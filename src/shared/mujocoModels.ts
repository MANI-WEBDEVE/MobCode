export interface MujocoRobotModel {
  id: string;
  name: string;
  filename: string;
  category: 'Locomotion' | 'Manipulation' | 'Control' | 'Physics';
  dof: string;
  description: string;
  defaultAutoDemo: boolean;
  xml: string;
}

export function isMujocoOrUrdfXml(content: string, filename = ''): boolean {
  const lowerName = filename.toLowerCase();
  if (lowerName.endsWith('.mjcf') || lowerName.endsWith('.urdf')) {
    return true;
  }
  const head = content.slice(0, 4000);
  return /<\s*mujoco[\s>]/i.test(head) || /<\s*robot[\s>]/i.test(head);
}

export const MUJOCO_ROBOT_MODELS: MujocoRobotModel[] = [
  {
    id: 'humanoid',
    name: 'DeepMind Humanoid',
    filename: 'robots/humanoid.xml',
    category: 'Locomotion',
    dof: '21-DOF · 17 Actuators',
    description: 'Bipedal humanoid robot with torso, articulated arms, legs, feet, and torque actuators.',
    defaultAutoDemo: true,
    xml: `<mujoco model="humanoid">
  <compiler angle="degree" inertiafromgeom="true"/>
  <option timestep="0.004" iterations="50" solver="PGS" gravity="0 0 -9.81"/>

  <default>
    <joint armature="0.08" damping="1.8" limited="true"/>
    <geom conaffinity="1" condim="3" friction="0.9 0.1 0.1" rgba="0.82 0.56 0.34 1"/>
    <motor ctrllimited="true" ctrlrange="-1.0 1.0"/>
  </default>

  <asset>
    <material name="torso_mat" rgba="0.22 0.56 0.88 1"/>
    <material name="limb_mat" rgba="0.86 0.62 0.36 1"/>
    <material name="joint_mat" rgba="0.24 0.28 0.34 1"/>
    <material name="foot_mat" rgba="0.18 0.22 0.28 1"/>
    <material name="visor_mat" rgba="0.12 0.84 0.95 1"/>
  </asset>

  <worldbody>
    <light pos="0 -3 5" dir="0 0.5 -1" directional="true"/>
    <geom name="floor" type="plane" size="12 12 0.1" rgba="0.18 0.22 0.28 1"/>

    <body name="torso" pos="0 0 1.38">
      <joint name="root" type="free" armature="0" damping="0" limited="false"/>
      <geom name="torso_upper" type="capsule" fromto="0 -0.07 0 0 0.07 0" size="0.08" material="torso_mat"/>
      <geom name="torso_chest" type="box" pos="0 0 -0.04" size="0.095 0.125 0.11" material="torso_mat"/>

      <body name="head" pos="0 0 0.22">
        <geom name="head_sphere" type="sphere" pos="0 0 0" size="0.095" material="limb_mat"/>
        <geom name="visor" type="box" pos="0.075 0 0.01" size="0.03 0.065 0.028" material="visor_mat"/>
      </body>

      <body name="lower_waist" pos="0 0 -0.22">
        <joint name="abdomen_z" type="hinge" pos="0 0 0.06" axis="0 0 1" range="-45 45" stiffness="25"/>
        <joint name="abdomen_y" type="hinge" pos="0 0 0.06" axis="0 1 0" range="-60 30" stiffness="30"/>
        <geom name="waist_geom" type="capsule" fromto="0 -0.06 0 0 0.06 0" size="0.065" material="joint_mat"/>

        <body name="pelvis" pos="0 0 -0.15">
          <joint name="abdomen_x" type="hinge" pos="0 0 0.08" axis="1 0 0" range="-35 35" stiffness="25"/>
          <geom name="pelvis_geom" type="capsule" fromto="-0.02 -0.08 0 -0.02 0.08 0" size="0.07" material="torso_mat"/>

          <!-- Right Leg -->
          <body name="right_thigh" pos="0 -0.10 -0.05">
            <joint name="right_hip_x" type="hinge" pos="0 0 0" axis="1 0 0" range="-25 10" stiffness="20"/>
            <joint name="right_hip_z" type="hinge" pos="0 0 0" axis="0 0 1" range="-35 35" stiffness="15"/>
            <joint name="right_hip_y" type="hinge" pos="0 0 0" axis="0 1 0" range="-110 25" stiffness="30"/>
            <geom name="right_thigh_geom" type="capsule" fromto="0 0 0 0 0 -0.36" size="0.06" material="limb_mat"/>

            <body name="right_shin" pos="0 0 -0.40">
              <joint name="right_knee" type="hinge" pos="0 0 0.02" axis="0 -1 0" range="-140 -2" stiffness="15"/>
              <geom name="right_shin_geom" type="capsule" fromto="0 0 0 0 0 -0.34" size="0.048" material="limb_mat"/>

              <body name="right_foot" pos="0 0 -0.38">
                <joint name="right_ankle_y" type="hinge" pos="0 0 0.03" axis="0 1 0" range="-45 45" stiffness="12"/>
                <joint name="right_ankle_x" type="hinge" pos="0 0 0.03" axis="1 0 0" range="-30 30" stiffness="10"/>
                <geom name="right_foot_geom" type="box" pos="0.045 0 -0.02" size="0.10 0.05 0.028" material="foot_mat"/>
              </body>
            </body>
          </body>

          <!-- Left Leg -->
          <body name="left_thigh" pos="0 0.10 -0.05">
            <joint name="left_hip_x" type="hinge" pos="0 0 0" axis="-1 0 0" range="-25 10" stiffness="20"/>
            <joint name="left_hip_z" type="hinge" pos="0 0 0" axis="0 0 -1" range="-35 35" stiffness="15"/>
            <joint name="left_hip_y" type="hinge" pos="0 0 0" axis="0 1 0" range="-110 25" stiffness="30"/>
            <geom name="left_thigh_geom" type="capsule" fromto="0 0 0 0 0 -0.36" size="0.06" material="limb_mat"/>

            <body name="left_shin" pos="0 0 -0.40">
              <joint name="left_knee" type="hinge" pos="0 0 0.02" axis="0 -1 0" range="-140 -2" stiffness="15"/>
              <geom name="left_shin_geom" type="capsule" fromto="0 0 0 0 0 -0.34" size="0.048" material="limb_mat"/>

              <body name="left_foot" pos="0 0 -0.38">
                <joint name="left_ankle_y" type="hinge" pos="0 0 0.03" axis="0 1 0" range="-45 45" stiffness="12"/>
                <joint name="left_ankle_x" type="hinge" pos="0 0 0.03" axis="1 0 0" range="-30 30" stiffness="10"/>
                <geom name="left_foot_geom" type="box" pos="0.045 0 -0.02" size="0.10 0.05 0.028" material="foot_mat"/>
              </body>
            </body>
          </body>
        </body>
      </body>

      <!-- Right Arm -->
      <body name="right_upper_arm" pos="0 -0.17 0.05">
        <joint name="right_shoulder1" type="hinge" pos="0 0 0" axis="0 1 0" range="-85 85" stiffness="10"/>
        <joint name="right_shoulder2" type="hinge" pos="0 0 0" axis="1 0 0" range="-85 60" stiffness="10"/>
        <geom name="right_uarm_geom" type="capsule" fromto="0 0 0 0 -0.04 -0.26" size="0.042" material="limb_mat"/>
        <body name="right_lower_arm" pos="0 -0.04 -0.28">
          <joint name="right_elbow" type="hinge" pos="0 0 0" axis="0 1 0" range="-110 10" stiffness="8"/>
          <geom name="right_larm_geom" type="capsule" fromto="0 0 0 0.18 0 -0.12" size="0.034" material="limb_mat"/>
          <geom name="right_hand" type="sphere" pos="0.20 0 -0.13" size="0.042" material="joint_mat"/>
        </body>
      </body>

      <!-- Left Arm -->
      <body name="left_upper_arm" pos="0 0.17 0.05">
        <joint name="left_shoulder1" type="hinge" pos="0 0 0" axis="0 1 0" range="-85 85" stiffness="10"/>
        <joint name="left_shoulder2" type="hinge" pos="0 0 0" axis="-1 0 0" range="-85 60" stiffness="10"/>
        <geom name="left_uarm_geom" type="capsule" fromto="0 0 0 0 0.04 -0.26" size="0.042" material="limb_mat"/>
        <body name="left_lower_arm" pos="0 0.04 -0.28">
          <joint name="left_elbow" type="hinge" pos="0 0 0" axis="0 1 0" range="-110 10" stiffness="8"/>
          <geom name="left_larm_geom" type="capsule" fromto="0 0 0 0.18 0 -0.12" size="0.034" material="limb_mat"/>
          <geom name="left_hand" type="sphere" pos="0.20 0 -0.13" size="0.042" material="joint_mat"/>
        </body>
      </body>
    </body>
  </worldbody>

  <actuator>
    <motor name="abdomen_y" joint="abdomen_y" gear="90"/>
    <motor name="abdomen_z" joint="abdomen_z" gear="90"/>
    <motor name="abdomen_x" joint="abdomen_x" gear="80"/>
    <motor name="right_hip_x" joint="right_hip_x" gear="90"/>
    <motor name="right_hip_z" joint="right_hip_z" gear="70"/>
    <motor name="right_hip_y" joint="right_hip_y" gear="140"/>
    <motor name="right_knee" joint="right_knee" gear="120"/>
    <motor name="right_ankle_y" joint="right_ankle_y" gear="60"/>
    <motor name="left_hip_x" joint="left_hip_x" gear="90"/>
    <motor name="left_hip_z" joint="left_hip_z" gear="70"/>
    <motor name="left_hip_y" joint="left_hip_y" gear="140"/>
    <motor name="left_knee" joint="left_knee" gear="120"/>
    <motor name="left_ankle_y" joint="left_ankle_y" gear="60"/>
    <motor name="right_shoulder1" joint="right_shoulder1" gear="40"/>
    <motor name="right_elbow" joint="right_elbow" gear="35"/>
    <motor name="left_shoulder1" joint="left_shoulder1" gear="40"/>
    <motor name="left_elbow" joint="left_elbow" gear="35"/>
  </actuator>
</mujoco>
`,
  },
  {
    id: 'quadruped',
    name: 'Quadruped Robot Dog (Spot-Style)',
    filename: 'robots/quadruped_dog.xml',
    category: 'Locomotion',
    dof: '12-DOF · 12 Position Servos',
    description: '4-legged robotic dog with hip abduction, hip pitch, knee joints, LiDAR head, and PD position servos.',
    defaultAutoDemo: true,
    xml: `<mujoco model="quadruped_dog">
  <compiler angle="degree" coordinate="local"/>
  <option timestep="0.002" gravity="0 0 -9.81" iterations="40"/>

  <default>
    <joint armature="0.01" damping="1.2" limited="true"/>
    <geom friction="1.1 0.05 0.02" condim="3"/>
    <position kp="65" kv="3.2" ctrllimited="true"/>
  </default>

  <asset>
    <material name="chassis_yellow" rgba="0.96 0.72 0.12 1"/>
    <material name="carbon_dark" rgba="0.16 0.19 0.24 1"/>
    <material name="actuator_silver" rgba="0.70 0.75 0.80 1"/>
    <material name="paw_rubber" rgba="0.10 0.12 0.14 1"/>
    <material name="lidar_cyan" rgba="0.14 0.86 0.96 1"/>
  </asset>

  <worldbody>
    <light pos="2 -3 5" dir="-0.3 0.4 -1" directional="true"/>
    <geom name="floor" type="plane" size="15 15 0.1" rgba="0.18 0.22 0.28 1"/>

    <body name="trunk" pos="0 0 0.46">
      <joint name="root_free" type="free" armature="0" damping="0" limited="false"/>
      <geom name="body_main" type="box" size="0.26 0.115 0.065" material="chassis_yellow" mass="5.2"/>
      <geom name="body_spine" type="box" pos="0 0 0.068" size="0.20 0.075 0.018" material="carbon_dark" mass="0.6"/>
      <geom name="sensor_head" type="box" pos="0.265 0 0.01" size="0.035 0.08 0.045" material="carbon_dark" mass="0.4"/>
      <geom name="lidar_eye" type="cylinder" pos="0.295 0 0.02" euler="0 90 0" size="0.024 0.012" material="lidar_cyan" mass="0.05"/>

      <!-- Front-Left Leg -->
      <body name="fl_hip" pos="0.21 0.115 0">
        <joint name="fl_abd" type="hinge" axis="1 0 0" range="-35 35"/>
        <geom type="cylinder" euler="0 90 0" size="0.045 0.035" material="actuator_silver" mass="0.5"/>
        <body name="fl_thigh" pos="0 0.055 0">
          <joint name="fl_hip_pitch" type="hinge" axis="0 1 0" range="-75 110"/>
          <geom type="capsule" fromto="0 0 0 -0.05 0 -0.21" size="0.028" material="carbon_dark" mass="0.7"/>
          <body name="fl_calf" pos="-0.05 0 -0.21">
            <joint name="fl_knee" type="hinge" axis="0 1 0" range="-135 -15"/>
            <geom type="capsule" fromto="0 0 0 0.05 0 -0.21" size="0.022" material="chassis_yellow" mass="0.35"/>
            <geom name="fl_foot" type="sphere" pos="0.05 0 -0.21" size="0.03" material="paw_rubber" mass="0.1"/>
          </body>
        </body>
      </body>

      <!-- Front-Right Leg -->
      <body name="fr_hip" pos="0.21 -0.115 0">
        <joint name="fr_abd" type="hinge" axis="1 0 0" range="-35 35"/>
        <geom type="cylinder" euler="0 90 0" size="0.045 0.035" material="actuator_silver" mass="0.5"/>
        <body name="fr_thigh" pos="0 -0.055 0">
          <joint name="fr_hip_pitch" type="hinge" axis="0 1 0" range="-75 110"/>
          <geom type="capsule" fromto="0 0 0 -0.05 0 -0.21" size="0.028" material="carbon_dark" mass="0.7"/>
          <body name="fr_calf" pos="-0.05 0 -0.21">
            <joint name="fr_knee" type="hinge" axis="0 1 0" range="-135 -15"/>
            <geom type="capsule" fromto="0 0 0 0.05 0 -0.21" size="0.022" material="chassis_yellow" mass="0.35"/>
            <geom name="fr_foot" type="sphere" pos="0.05 0 -0.21" size="0.03" material="paw_rubber" mass="0.1"/>
          </body>
        </body>
      </body>

      <!-- Rear-Left Leg -->
      <body name="rl_hip" pos="-0.21 0.115 0">
        <joint name="rl_abd" type="hinge" axis="1 0 0" range="-35 35"/>
        <geom type="cylinder" euler="0 90 0" size="0.045 0.035" material="actuator_silver" mass="0.5"/>
        <body name="rl_thigh" pos="0 0.055 0">
          <joint name="rl_hip_pitch" type="hinge" axis="0 1 0" range="-75 110"/>
          <geom type="capsule" fromto="0 0 0 -0.05 0 -0.21" size="0.028" material="carbon_dark" mass="0.7"/>
          <body name="rl_calf" pos="-0.05 0 -0.21">
            <joint name="rl_knee" type="hinge" axis="0 1 0" range="-135 -15"/>
            <geom type="capsule" fromto="0 0 0 0.05 0 -0.21" size="0.022" material="chassis_yellow" mass="0.35"/>
            <geom name="rl_foot" type="sphere" pos="0.05 0 -0.21" size="0.03" material="paw_rubber" mass="0.1"/>
          </body>
        </body>
      </body>

      <!-- Rear-Right Leg -->
      <body name="rr_hip" pos="-0.21 -0.115 0">
        <joint name="rr_abd" type="hinge" axis="1 0 0" range="-35 35"/>
        <geom type="cylinder" euler="0 90 0" size="0.045 0.035" material="actuator_silver" mass="0.5"/>
        <body name="rr_thigh" pos="0 -0.055 0">
          <joint name="rr_hip_pitch" type="hinge" axis="0 1 0" range="-75 110"/>
          <geom type="capsule" fromto="0 0 0 -0.05 0 -0.21" size="0.028" material="carbon_dark" mass="0.7"/>
          <body name="rr_calf" pos="-0.05 0 -0.21">
            <joint name="rr_knee" type="hinge" axis="0 1 0" range="-135 -15"/>
            <geom type="capsule" fromto="0 0 0 0.05 0 -0.21" size="0.022" material="chassis_yellow" mass="0.35"/>
            <geom name="rr_foot" type="sphere" pos="0.05 0 -0.21" size="0.03" material="paw_rubber" mass="0.1"/>
          </body>
        </body>
      </body>
    </body>
  </worldbody>

  <actuator>
    <position name="fl_abd_act" joint="fl_abd" ctrlrange="-0.45 0.45"/>
    <position name="fl_hip_act" joint="fl_hip_pitch" ctrlrange="-0.9 1.2"/>
    <position name="fl_knee_act" joint="fl_knee" ctrlrange="-1.8 -0.3"/>
    <position name="fr_abd_act" joint="fr_abd" ctrlrange="-0.45 0.45"/>
    <position name="fr_hip_act" joint="fr_hip_pitch" ctrlrange="-0.9 1.2"/>
    <position name="fr_knee_act" joint="fr_knee" ctrlrange="-1.8 -0.3"/>
    <position name="rl_abd_act" joint="rl_abd" ctrlrange="-0.45 0.45"/>
    <position name="rl_hip_act" joint="rl_hip_pitch" ctrlrange="-0.9 1.2"/>
    <position name="rl_knee_act" joint="rl_knee" ctrlrange="-1.8 -0.3"/>
    <position name="rr_abd_act" joint="rr_abd" ctrlrange="-0.45 0.45"/>
    <position name="rr_hip_act" joint="rr_hip_pitch" ctrlrange="-0.9 1.2"/>
    <position name="rr_knee_act" joint="rr_knee" ctrlrange="-1.8 -0.3"/>
  </actuator>

  <keyframe>
    <key name="stand" qpos="0 0 0.42 1 0 0 0  0 0.35 -0.7  0 0.35 -0.7  0 0.35 -0.7  0 0.35 -0.7"
         ctrl="0 0.35 -0.7  0 0.35 -0.7  0 0.35 -0.7  0 0.35 -0.7"/>
  </keyframe>
</mujoco>
`,
  },
  {
    id: 'robot_arm_6dof',
    name: '6-DOF Robotic Arm + Gripper',
    filename: 'robots/robot_arm_6dof.xml',
    category: 'Manipulation',
    dof: '6-DOF Arm + 2-Finger Gripper',
    description: 'Industrial 6-axis articulated manipulator arm with parallel jaw gripper and pick-and-place cube.',
    defaultAutoDemo: true,
    xml: `<mujoco model="robot_arm_6dof">
  <compiler angle="radian"/>
  <option timestep="0.002" gravity="0 0 -9.81" integrator="implicitfast"/>

  <default>
    <joint armature="0.05" damping="1.8" limited="true"/>
    <position kp="120" kv="10" ctrllimited="true"/>
  </default>

  <asset>
    <material name="arm_white" rgba="0.90 0.92 0.95 1"/>
    <material name="arm_accent" rgba="0.12 0.54 0.92 1"/>
    <material name="arm_joint" rgba="0.18 0.22 0.28 1"/>
    <material name="target_orange" rgba="0.96 0.42 0.16 1"/>
    <material name="bench_slate" rgba="0.24 0.27 0.33 1"/>
  </asset>

  <worldbody>
    <light pos="1.5 -2.2 3.5" dir="-0.3 0.45 -1" directional="true"/>
    <geom name="floor" type="plane" size="8 8 0.1" rgba="0.16 0.20 0.26 1"/>

    <!-- Pick-and-place Target Cube & Pad -->
    <geom name="target_pad" type="cylinder" pos="0.48 0.0 0.015" size="0.14 0.015" material="bench_slate"/>
    <body name="pick_cube" pos="0.48 0.0 0.07">
      <joint name="cube_free" type="free" armature="0" damping="0" limited="false"/>
      <geom name="cube_geom" type="box" size="0.035 0.035 0.035" material="target_orange" mass="0.12" friction="1.4 0.1 0.05"/>
    </body>

    <!-- Pedestal & 6-DOF Arm -->
    <body name="pedestal" pos="0 0 0">
      <geom name="base_plate" type="cylinder" pos="0 0 0.04" size="0.16 0.04" material="arm_joint"/>
      <geom name="base_col" type="cylinder" pos="0 0 0.14" size="0.10 0.08" material="arm_white"/>

      <!-- Joint 1: Base Yaw -->
      <body name="link1" pos="0 0 0.22">
        <joint name="j1_base_yaw" type="hinge" axis="0 0 1" range="-2.9 2.9"/>
        <geom type="cylinder" pos="0 0 0.05" size="0.085 0.05" material="arm_accent" mass="2.2"/>
        <geom type="sphere" pos="0 0 0.11" size="0.075" material="arm_joint" mass="1.0"/>

        <!-- Joint 2: Shoulder Pitch -->
        <body name="link2" pos="0 0 0.11">
          <joint name="j2_shoulder" type="hinge" axis="0 1 0" range="-1.6 1.6"/>
          <geom type="capsule" fromto="0 0 0 0 0 0.36" size="0.052" material="arm_white" mass="2.6"/>
          <geom type="cylinder" pos="0 0 0.36" euler="1.5708 0 0" size="0.058 0.06" material="arm_joint" mass="0.8"/>

          <!-- Joint 3: Elbow Pitch -->
          <body name="link3" pos="0 0 0.36">
            <joint name="j3_elbow" type="hinge" axis="0 1 0" range="-2.2 2.2"/>
            <geom type="capsule" fromto="0 0 0 0.32 0 0" size="0.042" material="arm_white" mass="1.8"/>
            <geom type="cylinder" pos="0.32 0 0" euler="0 1.5708 0" size="0.044 0.045" material="arm_accent" mass="0.5"/>

            <!-- Joint 4: Forearm Roll -->
            <body name="link4" pos="0.32 0 0">
              <joint name="j4_forearm_roll" type="hinge" axis="1 0 0" range="-2.9 2.9"/>
              <geom type="capsule" fromto="0 0 0 0.12 0 0" size="0.036" material="arm_joint" mass="0.6"/>

              <!-- Joint 5: Wrist Pitch -->
              <body name="link5" pos="0.12 0 0">
                <joint name="j5_wrist_pitch" type="hinge" axis="0 1 0" range="-2.0 2.0"/>
                <geom type="capsule" fromto="0 0 0 0.08 0 0" size="0.032" material="arm_white" mass="0.4"/>

                <!-- Joint 6: Wrist Roll + Parallel Gripper -->
                <body name="ee_palm" pos="0.08 0 0">
                  <joint name="j6_wrist_roll" type="hinge" axis="1 0 0" range="-3.14 3.14"/>
                  <geom name="palm_block" type="box" pos="0.025 0 0" size="0.022 0.055 0.025" material="arm_joint" mass="0.25"/>
                  <site name="ee_tcp" pos="0.11 0 0" size="0.012" rgba="0.15 0.95 0.55 1"/>

                  <body name="left_finger" pos="0.045 0.042 0">
                    <joint name="gripper_left" type="slide" axis="0 -1 0" range="0 0.032"/>
                    <geom type="box" pos="0.04 0 0" size="0.042 0.010 0.016" material="arm_accent" mass="0.08" friction="1.8 0.1 0.05"/>
                  </body>

                  <body name="right_finger" pos="0.045 -0.042 0">
                    <joint name="gripper_right" type="slide" axis="0 1 0" range="0 0.032"/>
                    <geom type="box" pos="0.04 0 0" size="0.042 0.010 0.016" material="arm_accent" mass="0.08" friction="1.8 0.1 0.05"/>
                  </body>
                </body>
              </body>
            </body>
          </body>
        </body>
      </body>
    </body>
  </worldbody>

  <actuator>
    <position name="base_yaw" joint="j1_base_yaw" ctrlrange="-2.8 2.8"/>
    <position name="shoulder" joint="j2_shoulder" ctrlrange="-1.4 1.4"/>
    <position name="elbow" joint="j3_elbow" ctrlrange="-2.0 2.0"/>
    <position name="forearm_roll" joint="j4_forearm_roll" ctrlrange="-2.8 2.8"/>
    <position name="wrist_pitch" joint="j5_wrist_pitch" ctrlrange="-1.8 1.8"/>
    <position name="wrist_roll" joint="j6_wrist_roll" ctrlrange="-3.1 3.1"/>
    <position name="grip_left" joint="gripper_left" kp="45" kv="4" ctrlrange="0 0.032"/>
    <position name="grip_right" joint="gripper_right" kp="45" kv="4" ctrlrange="0 0.032"/>
  </actuator>

  <keyframe>
    <key name="ready_pose" qpos="0.48 0 0.07 1 0 0 0  0.0 0.35 0.65 0.0 0.55 0.0 0.0 0.0"
         ctrl="0.0 0.35 0.65 0.0 0.55 0.0 0.0 0.0"/>
  </keyframe>
</mujoco>
`,
  },
  {
    id: 'ant',
    name: 'MuJoCo Ant (RL Benchmark)',
    filename: 'robots/ant_v4.xml',
    category: 'Locomotion',
    dof: '8-DOF · 8 Torque Motors',
    description: 'Classic Google DeepMind / Gymnasium Ant-v4 4-legged locomotion benchmark robot.',
    defaultAutoDemo: true,
    xml: `<mujoco model="ant">
  <compiler angle="degree" coordinate="local" inertiafromgeom="true"/>
  <option integrator="RK4" timestep="0.005"/>

  <default>
    <joint armature="1" damping="1" limited="true"/>
    <geom conaffinity="1" condim="3" density="5.0" friction="1 0.5 0.5" rgba="0.82 0.58 0.34 1"/>
  </default>

  <worldbody>
    <light pos="0 -3 5" dir="0 0.4 -1" directional="true"/>
    <geom name="floor" type="plane" size="20 20 0.1" rgba="0.18 0.22 0.28 1"/>

    <body name="torso" pos="0 0 0.72">
      <joint name="root" type="free" armature="0" damping="0" limited="false"/>
      <geom name="torso_geom" type="sphere" pos="0 0 0" size="0.25" rgba="0.88 0.48 0.22 1"/>

      <!-- Front-Left Leg -->
      <body name="front_left_leg" pos="0 0 0">
        <geom name="aux_1_geom" type="capsule" fromto="0 0 0 0.2 0.2 0" size="0.08"/>
        <body name="aux_1" pos="0.2 0.2 0">
          <joint name="hip_1" type="hinge" pos="0 0 0" axis="0 0 1" range="-30 30"/>
          <geom name="left_leg_geom" type="capsule" fromto="0 0 0 0.2 0.2 0" size="0.08"/>
          <body pos="0.2 0.2 0">
            <joint name="ankle_1" type="hinge" pos="0 0 0" axis="-1 1 0" range="30 70"/>
            <geom name="left_ankle_geom" type="capsule" fromto="0 0 0 0.4 0.4 0" size="0.08" rgba="0.22 0.68 0.94 1"/>
          </body>
        </body>
      </body>

      <!-- Front-Right Leg -->
      <body name="front_right_leg" pos="0 0 0">
        <geom name="aux_2_geom" type="capsule" fromto="0 0 0 -0.2 0.2 0" size="0.08"/>
        <body name="aux_2" pos="-0.2 0.2 0">
          <joint name="hip_2" type="hinge" pos="0 0 0" axis="0 0 1" range="-30 30"/>
          <geom name="right_leg_geom" type="capsule" fromto="0 0 0 -0.2 0.2 0" size="0.08"/>
          <body pos="-0.2 0.2 0">
            <joint name="ankle_2" type="hinge" pos="0 0 0" axis="1 1 0" range="-70 -30"/>
            <geom name="right_ankle_geom" type="capsule" fromto="0 0 0 -0.4 0.4 0" size="0.08" rgba="0.22 0.68 0.94 1"/>
          </body>
        </body>
      </body>

      <!-- Back-Left Leg -->
      <body name="back_leg" pos="0 0 0">
        <geom name="aux_3_geom" type="capsule" fromto="0 0 0 -0.2 -0.2 0" size="0.08"/>
        <body name="aux_3" pos="-0.2 -0.2 0">
          <joint name="hip_3" type="hinge" pos="0 0 0" axis="0 0 1" range="-30 30"/>
          <geom name="back_leg_geom" type="capsule" fromto="0 0 0 -0.2 -0.2 0" size="0.08"/>
          <body pos="-0.2 -0.2 0">
            <joint name="ankle_3" type="hinge" pos="0 0 0" axis="-1 1 0" range="-70 -30"/>
            <geom name="third_ankle_geom" type="capsule" fromto="0 0 0 -0.4 -0.4 0" size="0.08" rgba="0.22 0.68 0.94 1"/>
          </body>
        </body>
      </body>

      <!-- Back-Right Leg -->
      <body name="right_back_leg" pos="0 0 0">
        <geom name="aux_4_geom" type="capsule" fromto="0 0 0 0.2 -0.2 0" size="0.08"/>
        <body name="aux_4" pos="0.2 -0.2 0">
          <joint name="hip_4" type="hinge" pos="0 0 0" axis="0 0 1" range="-30 30"/>
          <geom name="rightback_leg_geom" type="capsule" fromto="0 0 0 0.2 -0.2 0" size="0.08"/>
          <body pos="0.2 -0.2 0">
            <joint name="ankle_4" type="hinge" pos="0 0 0" axis="1 1 0" range="30 70"/>
            <geom name="fourth_ankle_geom" type="capsule" fromto="0 0 0 0.4 -0.4 0" size="0.08" rgba="0.22 0.68 0.94 1"/>
          </body>
        </body>
      </body>
    </body>
  </worldbody>

  <actuator>
    <motor name="hip_1" joint="hip_1" gear="150" ctrllimited="true" ctrlrange="-1 1"/>
    <motor name="ankle_1" joint="ankle_1" gear="150" ctrllimited="true" ctrlrange="-1 1"/>
    <motor name="hip_2" joint="hip_2" gear="150" ctrllimited="true" ctrlrange="-1 1"/>
    <motor name="ankle_2" joint="ankle_2" gear="150" ctrllimited="true" ctrlrange="-1 1"/>
    <motor name="hip_3" joint="hip_3" gear="150" ctrllimited="true" ctrlrange="-1 1"/>
    <motor name="ankle_3" joint="ankle_3" gear="150" ctrllimited="true" ctrlrange="-1 1"/>
    <motor name="hip_4" joint="hip_4" gear="150" ctrllimited="true" ctrlrange="-1 1"/>
    <motor name="ankle_4" joint="ankle_4" gear="150" ctrllimited="true" ctrlrange="-1 1"/>
  </actuator>
</mujoco>
`,
  },
  {
    id: 'half_cheetah',
    name: 'HalfCheetah (Planar Runner)',
    filename: 'robots/half_cheetah.xml',
    category: 'Locomotion',
    dof: '6-DOF · 6 High-Torque Motors',
    description: 'Planar high-speed running cheetah robot used in RL & continuous control research.',
    defaultAutoDemo: true,
    xml: `<mujoco model="half_cheetah">
  <compiler angle="radian" coordinate="local" inertiafromgeom="true"/>
  <option timestep="0.005" gravity="0 0 -9.81"/>

  <default>
    <joint armature="0.1" damping="0.05" limited="true" stiffness="8"/>
    <geom conaffinity="1" condim="3" friction="0.6 0.1 0.1" rgba="0.92 0.60 0.22 1"/>
    <motor ctrllimited="true" ctrlrange="-1 1"/>
  </default>

  <worldbody>
    <light pos="0 -3 4" dir="0 0.5 -1" directional="true"/>
    <geom name="floor" type="plane" size="40 40 0.1" rgba="0.18 0.22 0.28 1"/>

    <body name="torso" pos="0 0 0.72">
      <joint name="rootx" type="slide" axis="1 0 0" armature="0" damping="0" limited="false" stiffness="0"/>
      <joint name="rootz" type="slide" axis="0 0 1" armature="0" damping="0" limited="false" stiffness="0"/>
      <joint name="rooty" type="hinge" axis="0 1 0" armature="0" damping="0" limited="false" stiffness="0"/>
      <geom name="torso" type="capsule" fromto="-0.5 0 0 0.5 0 0" size="0.048" rgba="0.94 0.56 0.18 1"/>
      <geom name="head" type="capsule" fromto="0.5 0 0.02 0.68 0 0.16" size="0.045" rgba="0.22 0.68 0.96 1"/>

      <body name="bthigh" pos="-0.5 0 0">
        <joint name="bthigh" type="hinge" axis="0 1 0" range="-0.52 1.05" damping="6" stiffness="220"/>
        <geom type="capsule" fromto="0 0 0 0.12 0 -0.26" size="0.046"/>
        <body name="bshin" pos="0.12 0 -0.26">
          <joint name="bshin" type="hinge" axis="0 1 0" range="-0.785 0.785" damping="4.5" stiffness="170"/>
          <geom type="capsule" fromto="0 0 0 -0.24 0 -0.18" size="0.04"/>
          <body name="bfoot" pos="-0.24 0 -0.18">
            <joint name="bfoot" type="hinge" axis="0 1 0" range="-0.4 0.785" damping="3" stiffness="110"/>
            <geom type="capsule" fromto="0 0 0 0.08 0 -0.16" size="0.036" rgba="0.18 0.22 0.28 1"/>
          </body>
        </body>
      </body>

      <body name="fthigh" pos="0.5 0 0">
        <joint name="fthigh" type="hinge" axis="0 1 0" range="-1.0 0.7" damping="4.5" stiffness="170"/>
        <geom type="capsule" fromto="0 0 0 -0.10 0 -0.24" size="0.044"/>
        <body name="fshin" pos="-0.10 0 -0.24">
          <joint name="fshin" type="hinge" axis="0 1 0" range="-1.2 0.87" damping="3" stiffness="120"/>
          <geom type="capsule" fromto="0 0 0 0.16 0 -0.18" size="0.038"/>
          <body name="ffoot" pos="0.16 0 -0.18">
            <joint name="ffoot" type="hinge" axis="0 1 0" range="-0.5 0.5" damping="1.5" stiffness="60"/>
            <geom type="capsule" fromto="0 0 0 0.06 0 -0.13" size="0.034" rgba="0.18 0.22 0.28 1"/>
          </body>
        </body>
      </body>
    </body>
  </worldbody>

  <actuator>
    <motor name="bthigh" joint="bthigh" gear="120"/>
    <motor name="bshin" joint="bshin" gear="90"/>
    <motor name="bfoot" joint="bfoot" gear="60"/>
    <motor name="fthigh" joint="fthigh" gear="120"/>
    <motor name="fshin" joint="fshin" gear="60"/>
    <motor name="ffoot" joint="ffoot" gear="30"/>
  </actuator>
</mujoco>
`,
  },
  {
    id: 'inverted_double_pendulum',
    name: 'Inverted Double Pendulum',
    filename: 'robots/inverted_double_pendulum.xml',
    category: 'Control',
    dof: '3-DOF · Cart Force Actuator',
    description: 'Classic nonlinear control cart-pole with two hinged links on a frictionless rail.',
    defaultAutoDemo: true,
    xml: `<mujoco model="inverted_double_pendulum">
  <compiler angle="radian"/>
  <option timestep="0.004" gravity="0 0 -9.81" integrator="RK4"/>

  <worldbody>
    <light pos="0 -2.5 3.5" dir="0 0.5 -1" directional="true"/>
    <geom name="floor" type="plane" size="8 8 0.1" rgba="0.16 0.20 0.26 1"/>
    <geom name="rail" type="capsule" fromto="-1.8 0 0.6 1.8 0 0.6" size="0.022" rgba="0.58 0.64 0.74 1" contype="0" conaffinity="0"/>
    <geom name="post_l" type="cylinder" pos="-1.8 0 0.3" size="0.03 0.3" rgba="0.28 0.33 0.40 1"/>
    <geom name="post_r" type="cylinder" pos="1.8 0 0.3" size="0.03 0.3" rgba="0.28 0.33 0.40 1"/>

    <body name="cart" pos="0 0 0.6">
      <joint name="slider" type="slide" axis="1 0 0" range="-1.5 1.5" limited="true" damping="0.15"/>
      <geom name="cart_box" type="box" size="0.16 0.09 0.06" rgba="0.18 0.64 0.96 1" mass="1.6"/>

      <body name="pole1" pos="0 0 0.04">
        <joint name="hinge1" type="hinge" axis="0 1 0" damping="0.02"/>
        <geom name="pole1_geom" type="capsule" fromto="0 0 0 0 0 0.55" size="0.028" rgba="0.96 0.64 0.16 1" mass="0.6"/>

        <body name="pole2" pos="0 0 0.55">
          <joint name="hinge2" type="hinge" axis="0 1 0" damping="0.02"/>
          <geom name="pole2_geom" type="capsule" fromto="0 0 0 0 0 0.50" size="0.024" rgba="0.94 0.32 0.38 1" mass="0.45"/>
          <site name="tip" pos="0 0 0.50" size="0.035" rgba="0.22 0.94 0.58 1"/>
        </body>
      </body>
    </body>
  </worldbody>

  <actuator>
    <motor name="cart_force" joint="slider" gear="85" ctrllimited="true" ctrlrange="-1 1"/>
  </actuator>

  <keyframe>
    <key name="upright_tilt" qpos="0.0 0.12 -0.08"/>
  </keyframe>
</mujoco>
`,
  },
  {
    id: 'dexterous_hand',
    name: '3-Finger Dexterous Hand',
    filename: 'robots/dexterous_hand.xml',
    category: 'Manipulation',
    dof: '9-DOF Hand + In-Hand Ball',
    description: 'Tri-finger articulated robotic hand grasping and manipulating a free-floating sphere.',
    defaultAutoDemo: true,
    xml: `<mujoco model="dexterous_hand">
  <compiler angle="radian"/>
  <option timestep="0.002" gravity="0 0 -9.81"/>

  <default>
    <joint armature="0.005" damping="0.25" limited="true"/>
    <position kp="18" kv="1.2" ctrllimited="true"/>
  </default>

  <asset>
    <material name="palm_mat" rgba="0.20 0.24 0.30 1"/>
    <material name="phalanx_mat" rgba="0.86 0.90 0.95 1"/>
    <material name="tip_mat" rgba="0.16 0.72 0.96 1"/>
    <material name="ball_mat" rgba="0.98 0.42 0.24 1"/>
  </asset>

  <worldbody>
    <light pos="0.6 -1.2 1.8" dir="-0.3 0.5 -1" directional="true"/>
    <geom name="floor" type="plane" size="4 4 0.1" rgba="0.16 0.20 0.26 1"/>

    <!-- Palm Mounted Facing Up -->
    <body name="palm" pos="0 0 0.14">
      <geom name="palm_base" type="cylinder" size="0.095 0.025" material="palm_mat"/>

      <!-- Finger 1 (0 deg) -->
      <body name="f1_base" pos="0.082 0 0.02" euler="0 0 0">
        <joint name="f1_j1" type="hinge" axis="0 -1 0" range="-0.3 1.2"/>
        <geom type="capsule" fromto="0 0 0 0 0 0.085" size="0.015" material="phalanx_mat" mass="0.08"/>
        <body name="f1_mid" pos="0 0 0.085">
          <joint name="f1_j2" type="hinge" axis="0 -1 0" range="0 1.4"/>
          <geom type="capsule" fromto="0 0 0 0 0 0.07" size="0.013" material="phalanx_mat" mass="0.06"/>
          <body name="f1_tip" pos="0 0 0.07">
            <joint name="f1_j3" type="hinge" axis="0 -1 0" range="0 1.3"/>
            <geom type="capsule" fromto="0 0 0 0 0 0.055" size="0.012" material="tip_mat" mass="0.04" friction="1.8 0.1 0.05"/>
          </body>
        </body>
      </body>

      <!-- Finger 2 (120 deg) -->
      <body name="f2_base" pos="-0.041 0.071 0.02" euler="0 0 2.0944">
        <joint name="f2_j1" type="hinge" axis="0 -1 0" range="-0.3 1.2"/>
        <geom type="capsule" fromto="0 0 0 0 0 0.085" size="0.015" material="phalanx_mat" mass="0.08"/>
        <body name="f2_mid" pos="0 0 0.085">
          <joint name="f2_j2" type="hinge" axis="0 -1 0" range="0 1.4"/>
          <geom type="capsule" fromto="0 0 0 0 0 0.07" size="0.013" material="phalanx_mat" mass="0.06"/>
          <body name="f2_tip" pos="0 0 0.07">
            <joint name="f2_j3" type="hinge" axis="0 -1 0" range="0 1.3"/>
            <geom type="capsule" fromto="0 0 0 0 0 0.055" size="0.012" material="tip_mat" mass="0.04" friction="1.8 0.1 0.05"/>
          </body>
        </body>
      </body>

      <!-- Finger 3 (240 deg) -->
      <body name="f3_base" pos="-0.041 -0.071 0.02" euler="0 0 -2.0944">
        <joint name="f3_j1" type="hinge" axis="0 -1 0" range="-0.3 1.2"/>
        <geom type="capsule" fromto="0 0 0 0 0 0.085" size="0.015" material="phalanx_mat" mass="0.08"/>
        <body name="f3_mid" pos="0 0 0.085">
          <joint name="f3_j2" type="hinge" axis="0 -1 0" range="0 1.4"/>
          <geom type="capsule" fromto="0 0 0 0 0 0.07" size="0.013" material="phalanx_mat" mass="0.06"/>
          <body name="f3_tip" pos="0 0 0.07">
            <joint name="f3_j3" type="hinge" axis="0 -1 0" range="0 1.3"/>
            <geom type="capsule" fromto="0 0 0 0 0 0.055" size="0.012" material="tip_mat" mass="0.04" friction="1.8 0.1 0.05"/>
          </body>
        </body>
      </body>
    </body>

    <!-- Object in Hand -->
    <body name="target_ball" pos="0 0 0.245">
      <joint name="ball_free" type="free" armature="0" damping="0" limited="false"/>
      <geom name="ball_geom" type="sphere" size="0.058" material="ball_mat" mass="0.15" friction="1.5 0.1 0.05"/>
    </body>
  </worldbody>

  <actuator>
    <position name="f1_prox" joint="f1_j1" ctrlrange="-0.2 1.0"/>
    <position name="f1_mid" joint="f1_j2" ctrlrange="0.0 1.2"/>
    <position name="f1_dist" joint="f1_j3" ctrlrange="0.0 1.0"/>
    <position name="f2_prox" joint="f2_j1" ctrlrange="-0.2 1.0"/>
    <position name="f2_mid" joint="f2_j2" ctrlrange="0.0 1.2"/>
    <position name="f2_dist" joint="f2_j3" ctrlrange="0.0 1.0"/>
    <position name="f3_prox" joint="f3_j1" ctrlrange="-0.2 1.0"/>
    <position name="f3_mid" joint="f3_j2" ctrlrange="0.0 1.2"/>
    <position name="f3_dist" joint="f3_j3" ctrlrange="0.0 1.0"/>
  </actuator>
</mujoco>
`,
  },
  {
    id: 'tendon_cradle',
    name: "Newton's Cradle & Tendons",
    filename: 'robots/newtons_cradle.xml',
    category: 'Physics',
    dof: '5-Sphere Contact Dynamics',
    description: 'High-precision MuJoCo contact restitution & spatial tendons with real-time drag perturbation.',
    defaultAutoDemo: false,
    xml: `<mujoco model="newtons_cradle">
  <option timestep="0.001" gravity="0 0 -9.81" integrator="RK4"/>

  <worldbody>
    <light pos="0 -2.5 3.5" dir="0 0.5 -1" directional="true"/>
    <geom name="floor" type="plane" size="6 6 0.1" rgba="0.16 0.20 0.26 1"/>

    <!-- Frame -->
    <geom type="capsule" fromto="-0.48 0 0.92 0.48 0 0.92" size="0.018" rgba="0.45 0.52 0.62 1" contype="0" conaffinity="0"/>
    <geom type="capsule" fromto="-0.48 0 0 -0.48 0 0.92" size="0.018" rgba="0.30 0.36 0.45 1"/>
    <geom type="capsule" fromto="0.48 0 0 0.48 0 0.92" size="0.018" rgba="0.30 0.36 0.45 1"/>

    <site name="anchor1" pos="-0.24 0 0.92" size="0.012" rgba="0.8 0.8 0.8 1"/>
    <site name="anchor2" pos="-0.12 0 0.92" size="0.012" rgba="0.8 0.8 0.8 1"/>
    <site name="anchor3" pos="0.00 0 0.92" size="0.012" rgba="0.8 0.8 0.8 1"/>
    <site name="anchor4" pos="0.12 0 0.92" size="0.012" rgba="0.8 0.8 0.8 1"/>
    <site name="anchor5" pos="0.24 0 0.92" size="0.012" rgba="0.8 0.8 0.8 1"/>

    <body name="ball1" pos="-0.24 0 0.92">
      <joint name="j1" type="hinge" axis="0 1 0" damping="0.001"/>
      <geom type="sphere" pos="0 0 -0.58" size="0.059" rgba="0.22 0.72 0.98 1" solref="0.004 0.05"/>
      <site name="b1" pos="0 0 -0.58" size="0.01" rgba="0.9 0.9 0.9 1"/>
    </body>
    <body name="ball2" pos="-0.12 0 0.92">
      <joint name="j2" type="hinge" axis="0 1 0" damping="0.001"/>
      <geom type="sphere" pos="0 0 -0.58" size="0.059" rgba="0.82 0.86 0.92 1" solref="0.004 0.05"/>
      <site name="b2" pos="0 0 -0.58" size="0.01" rgba="0.9 0.9 0.9 1"/>
    </body>
    <body name="ball3" pos="0.00 0 0.92">
      <joint name="j3" type="hinge" axis="0 1 0" damping="0.001"/>
      <geom type="sphere" pos="0 0 -0.58" size="0.059" rgba="0.82 0.86 0.92 1" solref="0.004 0.05"/>
      <site name="b3" pos="0 0 -0.58" size="0.01" rgba="0.9 0.9 0.9 1"/>
    </body>
    <body name="ball4" pos="0.12 0 0.92">
      <joint name="j4" type="hinge" axis="0 1 0" damping="0.001"/>
      <geom type="sphere" pos="0 0 -0.58" size="0.059" rgba="0.82 0.86 0.92 1" solref="0.004 0.05"/>
      <site name="b4" pos="0 0 -0.58" size="0.01" rgba="0.9 0.9 0.9 1"/>
    </body>
    <body name="ball5" pos="0.24 0 0.92">
      <joint name="j5" type="hinge" axis="0 1 0" damping="0.001"/>
      <geom type="sphere" pos="0 0 -0.58" size="0.059" rgba="0.98 0.56 0.20 1" solref="0.004 0.05"/>
      <site name="b5" pos="0 0 -0.58" size="0.01" rgba="0.9 0.9 0.9 1"/>
    </body>
  </worldbody>

  <tendon>
    <spatial name="wire1" width="0.004" rgba="0.72 0.78 0.88 1"><site site="anchor1"/><site site="b1"/></spatial>
    <spatial name="wire2" width="0.004" rgba="0.72 0.78 0.88 1"><site site="anchor2"/><site site="b2"/></spatial>
    <spatial name="wire3" width="0.004" rgba="0.72 0.78 0.88 1"><site site="anchor3"/><site site="b3"/></spatial>
    <spatial name="wire4" width="0.004" rgba="0.72 0.78 0.88 1"><site site="anchor4"/><site site="b4"/></spatial>
    <spatial name="wire5" width="0.004" rgba="0.72 0.78 0.88 1"><site site="anchor5"/><site site="b5"/></spatial>
  </tendon>

  <keyframe>
    <key name="release" qpos="0.85 0 0 0 0"/>
  </keyframe>
</mujoco>
`,
  },
];
