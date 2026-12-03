import time
import mujoco
import mujoco.viewer
from robot_descriptions.loaders.mujoco import load_robot_description

# 1. Load the robot model (the blueprint)
# This line loads the Franka Emika Panda XML model directly
# model = load_robot_description("panda_mj_description")
MODEL_XML = "/mnt/inam/Physical-robots/franka_emika_panda/scene.xml"
model = mujoco.MjModel.from_xml_path(MODEL_XML)

# 2. Initialize robot state (current condition)
data = mujoco.MjData(model) 


# 1. Reset the robot to the "home" position in the air (keyframe 0)
mujoco.mj_resetDataKeyframe(model, data, 0)

# 2. Disable the actuator strength (gain/stiffness) to make the motors effectively powerless
model.actuator_gainprm[:, 0] = 0
model.actuator_biasprm[:, 1] = 0

print("Franka robot loaded! Opening viewer...")

# 3. Launch the interactive viewer
with mujoco.viewer.launch_passive(model, data) as viewer:
    
    # Keep this loop running until the window is closed
    while viewer.is_running():
        step_start = time.time()

        # 4. Advance the physics simulation by one step
        mujoco.mj_step(model, data)

        # 5. Update the rendered screen
        viewer.sync()

        # Keep the simulation running at real-time speed
        time_until_next_step = model.opt.timestep - (time.time() - step_start)
        if time_until_next_step > 0:
            time.sleep(time_until_next_step)