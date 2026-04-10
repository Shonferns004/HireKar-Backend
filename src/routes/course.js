import { enrollCourse, generateImage, getCertificate, getContent, getCourseById, getCourses, getEnrolledCourses, getSkillPoints, updateCompletedChapters, updateSkillPoints } from "../controllers/courses.js"


export const courseRoutes = async (fastify, options) => {
    fastify.post('/generate-image',generateImage)
    fastify.post('/generate-video',getContent)
    fastify.get('/courses',getCourses)
    fastify.post('/enrolled-courses',getEnrolledCourses)
    fastify.post('/enroll-course',enrollCourse)
    fastify.get('/course/:id',getCourseById)
    fastify.put('/completed',updateCompletedChapters)
    fastify.post('/certificate',getCertificate)
    fastify.post('/skill-points',getSkillPoints)
    fastify.put('/update-skill-points',updateSkillPoints)
}