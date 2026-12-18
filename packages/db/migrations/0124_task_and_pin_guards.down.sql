drop trigger if exists post_pin_guard on posts;
drop function if exists app.post_pin_guard();
drop trigger if exists room_task_guard on collab_room_tasks;
drop function if exists app.room_task_guard();
