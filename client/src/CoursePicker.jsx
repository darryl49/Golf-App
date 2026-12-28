export default function CoursePicker({
  courses = [],
  value,
  onChange,
  label = 'Course',
  currentCourse = null,
}) {
  const options = [...courses];
  if (currentCourse?.id && !options.some((course) => course.id === currentCourse.id)) {
    options.unshift(currentCourse);
  }
  if (value && !options.some((course) => course.id === value) && currentCourse?.id === value) {
    options.unshift(currentCourse);
  }

  return (
    <div className="stack course-picker">
      {label ? <p className="tee-picker-label">{label}</p> : null}
      {options.map((course) => {
        const selected = course.id === value;
        return (
          <button
            key={course.id}
            type="button"
            className={`option course-option ${selected ? 'selected' : ''}`}
            aria-pressed={selected}
            onClick={() => onChange?.(course.id)}
          >
            <span className="radio" />
            <span>
              <strong>{course.name}</strong>
              {course.location ? <span className="desc">{course.location}</span> : null}
            </span>
          </button>
        );
      })}
      {!options.length && <p className="muted">No Cyprus courses are available yet.</p>}
    </div>
  );
}
